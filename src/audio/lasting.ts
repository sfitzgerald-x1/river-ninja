// The sounds that last: how loud each should be now, and from which side. Pure: it reads the level, asks the physics only for
// sight lines and changes nothing. Asking allocates nothing.
import type { CharacterView, FireZoneView, HudView, Level } from '../core/contract';
import type { Vec3 } from '../core/math';
import type { PhysicsWorld } from '../core/physics';
import { snowAt } from '../core/snow';
import { SOUNDS, type LastingName } from './sounds';

export const LASTING: readonly LastingName[] = ['berserk-on', 'phase-on', 'breath-charge', 'fire-zone', 'river', 'waterfall', 'campfire', 'wind'];

/** The player as drawn. The held charge is the HUD's own field: a CharacterView has none, so the game hands it on. */
export interface Heard extends CharacterView {
  fireCharge?: HudView['fireCharge'];
}

/** Time constants (s) up and down: after three of them 95 % of the way is done. */
export const GLIDE: Readonly<Record<LastingName, readonly [number, number]>> = {
  'berserk-on': [0.1 / 3, 0.25 / 3],
  'phase-on': [0.1 / 3, 0.25 / 3],
  'breath-charge': [0.1 / 3, 0.25 / 3],
  'fire-zone': [0.1, 0.25],
  river: [0.25, 0.25],
  waterfall: [0.25, 0.25],
  campfire: [0.25, 0.25],
  wind: [1.5, 1.5],
};

const CELL = 32; // m
const SIDE = 4; // m: nearer than this a source moves to the middle, so that walking through it does not flip the side
/** m: full loudness up to here. The ear is the camera, and that hangs about 6 m behind him: what he stands at is so far from it. A fall is
 *  heard over the river it feeds. */
const NEAR = { fire: 7, river: 7, fall: 18, camp: 7 };
const FAST = 1.5; // m/s: a river at its loudest (the journey's flow at 1.4)
const SHEET = 100; // m²: a fall at its loudest

const WIND_EVERY = 0.25; // s: one sight line each time
const RING = 30; // m: "the ground around him"
const RISE = 20; // m above it: as high as counts
const RIDGE = 10; // m: so far down on two opposite sides
const WALL = 8; // m: a wall nearer than this shelters
const ROOF = 12;
const D = Math.SQRT1_2;
/** Eight ways, each four places before its opposite. */
const WAYS_X = [1, D, 0, -D, -1, -D, 0, D];
const WAYS_Z = [0, D, 1, D, 0, -D, -1, -D];
/** Up, then four sides: opposite ones are 1 and 2, 3 and 4. */
const RAYS: readonly Vec3[] = [
  { x: 0, y: ROOF, z: 0 },
  { x: WALL, y: 0, z: 0 },
  { x: -WALL, y: 0, z: 0 },
  { x: 0, y: 0, z: WALL },
  { x: 0, y: 0, z: -WALL },
];

const unit = (v: number): number => Math.min(1, Math.max(0, v));

/** 1 up to `near`, then as 1/d, bent so that it ends at 0 at `reach`. */
export function fade(d: number, near: number, reach: number): number {
  if (d <= near) return 1;
  if (!(d < reach)) return 0;
  const end = near / reach;
  return (near / d - end) / (1 - end);
}

interface Cell {
  rivers: number[];
  falls: number[];
  camps: number[];
}
const each = (): Record<LastingName, number> => ({ 'berserk-on': 0, 'phase-on': 0, 'breath-charge': 0, 'fire-zone': 0, river: 0, waterfall: 0, campfire: 0, wind: 0 });

export class Places {
  /** 0..1, as of the last question. */
  readonly loud = each();
  /** -1 left … 1 right. */
  readonly side = each();
  private cells: Map<number, Cell> | null = null;
  /** Ten numbers a segment: start x, z; way x, z; 1 / length²; half width and its change; surface and its change; strength. */
  private readonly rivers: number[] = [];
  /** Eight numbers a fall: lip; way to the foot; 1 / length²; strength. */
  private readonly falls: number[] = [];
  /** Three numbers a fire. */
  private readonly camps: number[] = [];
  // the wind
  private readonly shut = RAYS.map(() => true); // until asked, he is under cover: it rises, never bursts in
  private ray = 0;
  private windAt = -Infinity;
  private readonly from: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly to: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly down = WAYS_X.map(() => 0);
  // the ear (the camera) and its right
  private x = 0;
  private y = 0;
  private z = 0;
  private rx = 1;
  private ry = 0;
  private rz = 0;

  constructor(
    private readonly level: Pick<Level, 'rivers' | 'falls' | 'decor' | 'backdrop'>,
    private readonly physics: Pick<PhysicsWorld, 'lineOfSight' | 'terrain'>,
  ) {}

  /** `m`: the camera's matrix (right = 0..2, place = 12..14); `now`: s, for the wind's own pace. Fills `loud` and `side`. */
  ask(m: ArrayLike<number>, now: number, me?: Heard, fires?: readonly FireZoneView[]): void {
    this.rx = m[0];
    this.ry = m[1];
    this.rz = m[2];
    this.x = m[12];
    this.y = m[13];
    this.z = m[14];
    this.loud['berserk-on'] = me?.berserk ? 1 : 0;
    this.loud['phase-on'] = me?.phased ? 1 : 0;
    this.loud['breath-charge'] = me?.fireCharge?.holding ? 1 : 0;
    this.burning(fires);
    const cell = (this.cells ?? this.build()).get(key(Math.floor(this.x / CELL), Math.floor(this.z / CELL)));
    this.water(cell);
    this.falling(cell);
    this.camping(cell);
    if (now >= this.windAt) {
      this.windAt = now + WIND_EVERY;
      this.blow(me);
    }
  }

  private sideOf(x: number, y: number, z: number, d: number): number {
    return (x * this.rx + y * this.ry + z * this.rz) / Math.max(d, SIDE);
  }

  /** Added as power (root of the squares): the nearest rules, and a field of patches is not a multiple of one. */
  private burning(fires: readonly FireZoneView[] | undefined): void {
    let sum = 0;
    let sides = 0;
    for (let i = 0; fires && i < fires.length; i++) {
      const f = fires[i];
      if (!(f.lit ?? f.age >= (f.dangerStart ?? 0))) continue;
      let x = f.pos.x - this.x;
      const y = f.pos.y - this.y;
      let z = f.pos.z - this.z;
      const flat = Math.sqrt(x * x + z * z);
      const k = flat > f.radius ? 1 - f.radius / flat : 0; // to its edge
      x *= k;
      z *= k;
      const d = Math.sqrt(x * x + y * y + z * z);
      const v = fade(d, NEAR.fire, SOUNDS['fire-zone'].reach);
      sum += v * v;
      sides += v * v * this.sideOf(x, y, z, d);
    }
    this.loud['fire-zone'] = Math.min(1, Math.sqrt(sum));
    if (sum > 0) this.side['fire-zone'] = sides / sum;
  }

  /** The loudest segment alone: a bend or a second reach beside it is the same water. */
  private water(cell: Cell | undefined): void {
    let best = 0;
    const s = this.rivers;
    for (let n = 0; cell && n < cell.rivers.length; n++) {
      const i = cell.rivers[n];
      const t = unit(((this.x - s[i]) * s[i + 2] + (this.z - s[i + 1]) * s[i + 3]) * s[i + 4]);
      let x = s[i] + s[i + 2] * t - this.x;
      let z = s[i + 1] + s[i + 3] * t - this.z;
      const y = s[i + 7] + s[i + 8] * t - this.y;
      const flat = Math.sqrt(x * x + z * z);
      const half = s[i + 5] + s[i + 6] * t;
      const k = flat > half ? 1 - half / flat : 0; // to the bank, not to the middle
      x *= k;
      z *= k;
      const d = Math.sqrt(x * x + y * y + z * z);
      const v = fade(d, NEAR.river, SOUNDS.river.reach) * s[i + 9];
      if (v <= best) continue;
      best = v;
      this.side.river = this.sideOf(x, y, z, d);
    }
    this.loud.river = best;
  }

  private falling(cell: Cell | undefined): void {
    let best = 0;
    const s = this.falls;
    for (let n = 0; cell && n < cell.falls.length; n++) {
      const i = cell.falls[n];
      const t = unit(((this.x - s[i]) * s[i + 3] + (this.y - s[i + 1]) * s[i + 4] + (this.z - s[i + 2]) * s[i + 5]) * s[i + 6]);
      const x = s[i] + s[i + 3] * t - this.x;
      const y = s[i + 1] + s[i + 4] * t - this.y;
      const z = s[i + 2] + s[i + 5] * t - this.z;
      const d = Math.sqrt(x * x + y * y + z * z);
      const v = fade(d, NEAR.fall, SOUNDS.waterfall.reach) * s[i + 7];
      if (v <= best) continue;
      best = v;
      this.side.waterfall = this.sideOf(x, y, z, d);
    }
    this.loud.waterfall = best;
  }

  private camping(cell: Cell | undefined): void {
    let best = 0;
    const s = this.camps;
    for (let n = 0; cell && n < cell.camps.length; n++) {
      const i = cell.camps[n];
      const x = s[i] - this.x;
      const y = s[i + 1] - this.y;
      const z = s[i + 2] - this.z;
      const d = Math.sqrt(x * x + y * y + z * z);
      const v = fade(d, NEAR.camp, SOUNDS.campfire.reach);
      if (v <= best) continue;
      best = v;
      this.side.campfire = this.sideOf(x, y, z, d);
    }
    this.loud.campfire = best;
  }

  /** A breath of it anywhere in the open; more with height over the land around, on a ridge, and in the snow; hardly any between walls or under a roof. */
  private blow(me: Heard | undefined): void {
    const x = me ? me.pos.x : this.x;
    const y = me ? me.pos.y : this.y - 1.5;
    const z = me ? me.pos.z : this.z;
    // one sight line a time: the whole round takes 1.25 s, and the wind is slower than that
    const r = RAYS[this.ray];
    this.from.x = x;
    this.from.y = y + 1.5;
    this.from.z = z;
    this.to.x = x + r.x;
    this.to.y = y + 1.5 + r.y;
    this.to.z = z + r.z;
    this.shut[this.ray] = !this.physics.lineOfSight(this.from, this.to);
    this.ray = (this.ray + 1) % RAYS.length;

    let mean = 0;
    for (let i = 0; i < 8; i++) {
      this.down[i] = y - this.physics.terrain.height(x + WAYS_X[i] * RING, z + WAYS_Z[i] * RING);
      mean += this.down[i] / 8;
    }
    let ridge = 0;
    for (let i = 0; i < 4; i++) ridge = Math.max(ridge, Math.min(this.down[i], this.down[i + 4]));
    const open = 0.12 + 0.4 * unit(mean / RISE) + 0.25 * unit(ridge / RIDGE) + 0.23 * snowAt(this.level, y);

    const s = this.shut;
    let walls = 0;
    for (let i = 1; i < s.length; i++) if (s[i]) walls++;
    this.loud.wind = open * (s[0] ? 0.05 : (s[1] && s[2]) || (s[3] && s[4]) ? 0.12 : 1 - 0.25 * walls);
  }

  /** Every source in all the squares it can be heard in: a question then looks at one square. */
  private build(): Map<number, Cell> {
    const cells = (this.cells = new Map<number, Cell>());
    const put = (kind: keyof Cell, i: number, ax: number, az: number, bx: number, bz: number, pad: number): void => {
      const x1 = Math.floor((Math.max(ax, bx) + pad) / CELL);
      const z1 = Math.floor((Math.max(az, bz) + pad) / CELL);
      for (let cx = Math.floor((Math.min(ax, bx) - pad) / CELL); cx <= x1; cx++)
        for (let cz = Math.floor((Math.min(az, bz) - pad) / CELL); cz <= z1; cz++) {
          let cell = cells.get(key(cx, cz));
          if (!cell) cells.set(key(cx, cz), (cell = { rivers: [], falls: [], camps: [] }));
          cell[kind].push(i);
        }
    };
    const { rivers, falls, camps } = this;
    for (const r of this.level.rivers) {
      const strength = unit(r.flow / FAST);
      if (!(strength > 0)) continue; // a pond is silent
      for (let i = 0; i < r.points.length - 1; i++) {
        const a = r.points[i];
        const b = r.points[i + 1];
        const ex = b.x - a.x;
        const ez = b.y - a.y;
        const l2 = ex * ex + ez * ez;
        const [h0, h1] = [r.widths[i] / 2, r.widths[i + 1] / 2];
        put('rivers', rivers.length, a.x, a.y, b.x, b.y, SOUNDS.river.reach + Math.max(h0, h1));
        rivers.push(a.x, a.y, ex, ez, l2 > 0 ? 1 / l2 : 0, h0, h1 - h0, r.surfaceY[i], r.surfaceY[i + 1] - r.surfaceY[i], strength);
      }
    }
    for (const { lip, foot, drop, halfWidth } of this.level.falls ?? []) {
      const ex = foot.x - lip.x;
      const ey = foot.y - lip.y;
      const ez = foot.z - lip.z;
      const l2 = ex * ex + ey * ey + ez * ez;
      put('falls', falls.length, lip.x, lip.z, foot.x, foot.z, SOUNDS.waterfall.reach);
      falls.push(lip.x, lip.y, lip.z, ex, ey, ez, l2 > 0 ? 1 / l2 : 0, 0.3 + 0.7 * unit(Math.sqrt((drop * 2 * halfWidth) / SHEET)));
    }
    for (const { kind, pos } of this.level.decor) {
      if (kind !== 'campfire') continue;
      put('camps', camps.length, pos.x, pos.z, pos.x, pos.z, SOUNDS.campfire.reach);
      camps.push(pos.x, pos.y, pos.z);
    }
    return cells;
  }
}

/** A small whole number (the world lies within 32 km), so that a question makes no garbage. */
const key = (cx: number, cz: number): number => (cx + 1024) * 2048 + cz + 1024;
