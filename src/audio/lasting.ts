// The sounds that last: how loud each should be now, and from which side. Pure: it reads the level, asks the physics only for
// sight lines and changes nothing. Asking allocates nothing.
import type { CharacterView, FireZoneView, HudView, Level } from '../core/contract';
import type { Rng, Vec3 } from '../core/math';
import type { PhysicsWorld } from '../core/physics';
import { snowAt } from '../core/snow';
import { BEDS, CLOSE, NO_SEASON, Seasons, farLeft, windLeft } from './seasons';
import { CIRCLE, SOUNDS, type LastingName } from './sounds';

export const LASTING: readonly LastingName[] = [
  'berserk-on', 'phase-on', 'breath-charge', 'breath-charge-2', 'breath-charge-3', 'circle-charge', 'circle-charge-2', 'circle-charge-3', 'fire-zone',
  'stream', 'river', 'waterfall-near', 'waterfall-far',
  'wind-bamboo', 'wind-leaves', 'wind-snow',
  'campfire', 'rain', 'storm',
  'season-spring', 'season-summer',
];

/** The player as drawn. The held charge is the HUD's own field: a CharacterView has none, so the game hands it on; the weather likewise. */
export interface Heard extends CharacterView {
  fireCharge?: HudView['fireCharge'];
  /** Without it, it is dry. */
  weather?: 'rain' | 'storm';
}

/** Time constants (s) up and down: after three of them 95 % of the way is done. */
export const GLIDE: Readonly<Record<LastingName, readonly [number, number]>> = {
  'berserk-on': [0.1 / 3, 0.25 / 3],
  'phase-on': [0.1 / 3, 0.25 / 3],
  // (gone at once when he lets go or is hit)
  'breath-charge': [0.12 / 3, 0.15 / 3],
  'breath-charge-2': [0.12 / 3, 0.15 / 3],
  'breath-charge-3': [0.12 / 3, 0.15 / 3],
  'circle-charge': [0.12 / 3, 0.15 / 3],
  'circle-charge-2': [0.12 / 3, 0.15 / 3],
  'circle-charge-3': [0.12 / 3, 0.15 / 3],
  'fire-zone': [0.1, 0.25],
  stream: [0.25, 0.25],
  river: [0.25, 0.25],
  'waterfall-near': [0.25, 0.25],
  'waterfall-far': [0.25, 0.25],
  'wind-bamboo': [1.5, 1.5],
  'wind-leaves': [1.5, 1.5],
  'wind-snow': [1.5, 1.5],
  campfire: [0.25, 0.25],
  rain: [1.5, 1.5],
  storm: [1.5, 1.5],
  'season-spring': [1.5, 1.5],
  'season-summer': [1.5, 1.5],
};

const CELL = 32; // m
const SIDE = 4; // m: nearer than this a source moves to the middle, so that walking through it does not flip the side
/** m: full loudness up to here. The ear is the camera, and that hangs about 6 m behind him: what he stands at is so far from it. A fall is
 *  heard over the river it feeds. */
const NEAR = { fire: 7, stream: 8, river: 7, fall: 18, fallFar: 34, camp: 7 };
/** m/s: a small stream at its loudest (brooks flow slower than a wide valley river). */
const STREAM_FAST = 0.8;
/** m: wider pan-softening for water, so a stretch of river feels broad along its bank rather than pinned to one point. */
const SIDE_WATER = 6;
/** m wide: up to the first all stream, from the second all river, between them a share of each. */
const STREAM_WIDE = 3.5;
const RIVER_WIDE = 6;
/** So much of the far fall is gone where the near one is at its full. */
const FAR_YIELDS = 0.85;
/** Rain and storm under a roof. */
const UNDER_ROOF = 0.25;
/** … and the bed of a season. */
const SEASON_UNDER_ROOF = 0.4;
const FAST = 1.5; // m/s: a river at its loudest (the journey's flow at 1.4)
const SHEET = 100; // m²: a fall at its loudest

const CROWN = 10; // m: a tree so near him can be heard to stir
const BARK = 1.2; // m from its middle
const EYES = 1.6; // m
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
  /** How many canes, and how many trees with leaves or needles, stand in this square and the eight around it. */
  bamboo: number;
  leaves: number;
  /** Three numbers a crown: the foot of each tree there. */
  crowns: number[];
}
const each = (): Record<LastingName, number> => ({
  'berserk-on': 0, 'phase-on': 0, 'breath-charge': 0, 'breath-charge-2': 0, 'breath-charge-3': 0, 'circle-charge': 0, 'circle-charge-2': 0, 'circle-charge-3': 0, 'fire-zone': 0,
  stream: 0, river: 0, 'waterfall-near': 0, 'waterfall-far': 0,
  'wind-bamboo': 0, 'wind-leaves': 0, 'wind-snow': 0,
  campfire: 0, rain: 0, storm: 0,
  'season-spring': 0, 'season-summer': 0,
});


const BREATHS = ['breath-charge', 'breath-charge-2', 'breath-charge-3'] as const;
const HANDS_OVER = 0.3; // s from one charge of the held breath to the next

export class Places {
  /** 0..1, as of the last question. */
  readonly loud = each();
  /** -1 left … 1 right. */
  readonly side = each();
  /** The seasons' shares where he was at the last question. */
  shares: readonly number[] = NO_SEASON;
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
  private readonly tree: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly eye: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly bark: Vec3 = { x: 0, y: 0, z: 0 };
  // the ear (the camera) and its right
  private x = 0;
  private y = 0;
  private z = 0;
  private rx = 1;
  private ry = 0;
  private rz = 0;

  /** The charge that is heard, between two while one takes over; 0: he holds none. */
  private fire = 0;
  private heldAt = 0;

  constructor(
    private readonly level: Pick<Level, 'rivers' | 'falls' | 'decor' | 'backdrop' | 'paths'>,
    private readonly physics: Pick<PhysicsWorld, 'lineOfSight' | 'terrain'>,
    readonly seasons: Seasons = new Seasons(level.paths),
  ) {}

  /** Something is over his head, by the last sight line upwards. */
  get roof(): boolean {
    return this.shut[0];
  }

  /** Sorts the level's sources now (≈ 15 ms on the journey) and not at the first question, which comes with his first key. */
  prepare(): void {
    if (!this.cells) this.build();
  }

  /** `m`: the camera's matrix (right = 0..2, place = 12..14); `now`: s, for the wind's own pace. Fills `loud` and `side`. */
  ask(m: ArrayLike<number>, now: number, me?: Heard, fires?: readonly FireZoneView[]): void {
    this.rx = m[0];
    this.ry = m[1];
    this.rz = m[2];
    this.x = m[12];
    this.y = m[13];
    this.z = m[14];
    this.shares = this.seasons.weights(me ? me.pos.x : this.x, me ? me.pos.z : this.z);
    this.loud['berserk-on'] = me?.berserk ? 1 : 0;
    this.loud['phase-on'] = me?.phased ? 1 : 0;
    // (his charged circle: the HUD tells its charge as it does a held fireball's, but only `swirlFire` says that there is fire in it)
    const circle = me?.swirlFire;
    const held = circle ? { level: circle, progress: me.fireCharge?.progress ?? 1 } : me?.fireCharge?.holding && me.anim !== 'chargeWindup' ? me.fireCharge : undefined;
    const gathers = circle ? CIRCLE.gathers : BREATHS;
    const swells = held ? 0.7 + 0.3 * unit(held.progress) : 0; // towards the next charge
    // one line upwards: a charge begins as loud as the one before it ended, and takes over from it within HANDS_OVER, at equal power
    const step = Math.max(0, now - this.heldAt) / HANDS_OVER;
    this.heldAt = now;
    this.fire = !held ? 0 : this.fire === 0 ? held.level : this.fire + Math.max(-step, Math.min(step, held.level - this.fire));
    for (const n of BREATHS) this.loud[n] = 0;
    for (const n of CIRCLE.gathers) this.loud[n] = 0;
    for (let i = 0; i < gathers.length; i++) {
      const part = held ? Math.max(0, 1 - Math.abs(this.fire - i - 1)) : 0;
      this.loud[gathers[i]] = Math.sin(part * Math.PI / 2) * (i + 1 === held?.level ? swells : 1);
    }
    this.burning(fires);
    const cell = (this.cells ?? this.build()).get(key(Math.floor(this.x / CELL), Math.floor(this.z / CELL)));
    this.water(cell);
    this.falling(cell);
    this.camping(cell);
    if (now >= this.windAt) {
      this.windAt = now + WIND_EVERY;
      this.blow(me, cell);
    }
    this.pour(me); // (after the wind's sight line: it may just have found the roof)
    for (const { name, gain } of BEDS) {
      let power = 0;
      for (let i = 0; i < gain.length; i++) power += (this.shares[i] * gain[i]) ** 2;
      this.loud[name] = Math.sqrt(power) * (this.roof ? SEASON_UNDER_ROOF : 1);
    }
  }

  /** One of the trees with leaves or needles that stand within `CROWN` of his feet, by chance; null: there is none, or a wall hides this one from him. The same object each time. */
  crown(x: number, y: number, z: number, rng: Rng): Vec3 | null {
    const list = this.cells?.get(key(Math.floor(x / CELL), Math.floor(z / CELL)))?.crowns;
    let n = 0;
    for (let i = 0; list && i < list.length; i += 3) {
      if ((list[i] - x) ** 2 + (list[i + 2] - z) ** 2 > CROWN * CROWN || !rng.chance(1 / ++n)) continue;
      this.tree.x = list[i];
      this.tree.y = list[i + 1];
      this.tree.z = list[i + 2];
    }
    if (n === 0) return null;
    // (as far as its bark, which would hide the rest)
    const { eye, bark, tree } = this, part = Math.max(0, 1 - BARK / Math.max(BARK, Math.hypot(tree.x - x, tree.z - z)));
    eye.x = x;
    eye.y = y + EYES;
    eye.z = z;
    bark.x = x + (tree.x - x) * part;
    bark.y = eye.y + (tree.y + EYES - eye.y) * part;
    bark.z = z + (tree.z - z) * part;
    return this.physics.lineOfSight(eye, bark) ? tree : null;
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

  /** The loudest segment alone for loudness (a bend or a second reach beside it is the same water), and power-weighted side across the
   *  stretch so a wide river feels broad along its bank rather than pinned to one point. At a mouth the river masks the brook cleanly. */
  private water(cell: Cell | undefined): void {
    let river = 0;
    let stream = 0;
    let rPow = 0;
    let rSide = 0;
    let sPow = 0;
    let sSide = 0;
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
      const riverShare = unit((2 * half - STREAM_WIDE) / (RIVER_WIDE - STREAM_WIDE));
      const vRiver = fade(d, NEAR.river, SOUNDS.river.reach) * s[i + 9] * riverShare;
      const streamStrength = unit((s[i + 9] * FAST) / STREAM_FAST);
      const vStream = fade(d, NEAR.stream, SOUNDS.stream.reach) * streamStrength * (1 - riverShare);
      if (vRiver > 0) {
        const w = vRiver * vRiver;
        rPow += w;
        rSide += w * ((x * this.rx + y * this.ry + z * this.rz) / Math.max(d, SIDE_WATER));
        if (vRiver > river) river = vRiver;
      }
      if (vStream > 0) {
        const w = vStream * vStream;
        sPow += w;
        sSide += w * ((x * this.rx + y * this.ry + z * this.rz) / Math.max(d, SIDE));
        if (vStream > stream) stream = vStream;
      }
    }
    this.loud.river = river;
    if (rPow > 0) this.side.river = rSide / rPow;
    this.loud.stream = stream * (1 - river);
    if (sPow > 0) this.side.stream = sSide / sPow;
  }

  /** Two sounds of one fall: from afar the far one, which gives way to the near one as he comes up to it. */
  private falling(cell: Cell | undefined): void {
    let near = 0;
    let far = 0;
    const wide = farLeft(this.shares);
    const s = this.falls;
    for (let n = 0; cell && n < cell.falls.length; n++) {
      const i = cell.falls[n];
      const t = unit(((this.x - s[i]) * s[i + 3] + (this.y - s[i + 1]) * s[i + 4] + (this.z - s[i + 2]) * s[i + 5]) * s[i + 6]);
      const x = s[i] + s[i + 3] * t - this.x;
      const y = s[i + 1] + s[i + 4] * t - this.y;
      const z = s[i + 2] + s[i + 5] * t - this.z;
      const d = Math.sqrt(x * x + y * y + z * z);
      const nearFade = wide * fade(d, NEAR.fall, SOUNDS['waterfall-near'].reach) + (1 - wide) * fade(d, NEAR.fall, CLOSE);
      const vNear = nearFade * s[i + 7];
      const vFar = wide * fade(d, NEAR.fallFar, SOUNDS['waterfall-far'].reach) * (1 - FAR_YIELDS * nearFade) * s[i + 7];
      if (vNear > near) {
        near = vNear;
        this.side['waterfall-near'] = this.sideOf(x, y, z, d);
      }
      if (vFar > far) {
        far = vFar;
        this.side['waterfall-far'] = this.sideOf(x, y, z, d);
      }
    }
    this.loud['waterfall-near'] = near;
    this.loud['waterfall-far'] = far;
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

  /** A breath of it anywhere in the open; more with height over the land around, on a ridge, and in the snow; hardly any between walls or under a roof.
   *  What it blows through says which of the three it is: snow first, then canes and leaves by their number; on bare ground, leaves. */
  private blow(me: Heard | undefined, cell: Cell | undefined): void {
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
    const snow = snowAt(this.level, y) * this.seasons.snowy(x, z);
    const open = 0.12 + 0.4 * unit(mean / RISE) + 0.25 * unit(ridge / RIDGE) + 0.23 * snow;

    const s = this.shut;
    let walls = 0;
    for (let i = 1; i < s.length; i++) if (s[i]) walls++;
    const base = windLeft(this.shares) * open * (s[0] ? 0.05 : (s[1] && s[2]) || (s[3] && s[4]) ? 0.12 : 1 - 0.25 * walls);
    const dry = 1 - snow;
    const canes = cell ? cell.bamboo : 0;
    const trees = canes + (cell ? cell.leaves : 0);
    const bambooShare = trees > 0 ? dry * (canes / trees) : 0;
    this.loud['wind-snow'] = base * snow;
    this.loud['wind-bamboo'] = base * bambooShare;
    this.loud['wind-leaves'] = base * (dry - bambooShare);
  }

  /** Rain and storm come from all round, softer under a roof. */
  private pour(me: Heard | undefined): void {
    const weather = me?.weather;
    const roof = this.shut[0] ? UNDER_ROOF : 1;
    this.loud.rain = weather === 'rain' ? roof : 0;
    this.loud.storm = weather === 'storm' ? roof : 0;
  }

  /** Every source in all the squares it can be heard in: a question then looks at one square. */
  private build(): Map<number, Cell> {
    const cells = (this.cells = new Map<number, Cell>());
    const cellAt = (cx: number, cz: number): Cell => {
      let cell = cells.get(key(cx, cz));
      if (!cell) cells.set(key(cx, cz), (cell = { rivers: [], falls: [], camps: [], bamboo: 0, leaves: 0, crowns: [] }));
      return cell;
    };
    const put = (kind: 'rivers' | 'falls' | 'camps', i: number, ax: number, az: number, bx: number, bz: number, pad: number): void => {
      const x1 = Math.floor((Math.max(ax, bx) + pad) / CELL);
      const z1 = Math.floor((Math.max(az, bz) + pad) / CELL);
      for (let cx = Math.floor((Math.min(ax, bx) - pad) / CELL); cx <= x1; cx++)
        for (let cz = Math.floor((Math.min(az, bz) - pad) / CELL); cz <= z1; cz++) cellAt(cx, cz)[kind].push(i);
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
        put('rivers', rivers.length, a.x, a.y, b.x, b.y, Math.max(SOUNDS.river.reach, SOUNDS.stream.reach) + Math.max(h0, h1));
        rivers.push(a.x, a.y, ex, ez, l2 > 0 ? 1 / l2 : 0, h0, h1 - h0, r.surfaceY[i], r.surfaceY[i + 1] - r.surfaceY[i], strength);
      }
    }
    for (const { lip, foot, drop, halfWidth } of this.level.falls ?? []) {
      const ex = foot.x - lip.x;
      const ey = foot.y - lip.y;
      const ez = foot.z - lip.z;
      const l2 = ex * ex + ey * ey + ez * ez;
      put('falls', falls.length, lip.x, lip.z, foot.x, foot.z, SOUNDS['waterfall-far'].reach);
      falls.push(lip.x, lip.y, lip.z, ex, ey, ez, l2 > 0 ? 1 / l2 : 0, 0.3 + 0.7 * unit(Math.sqrt((drop * 2 * halfWidth) / SHEET)));
    }
    for (const { kind, tag, pos } of this.level.decor) {
      const bamboo = kind === 'bamboo';
      if (bamboo || kind === 'blossom' || kind === 'maple' || kind === 'pine') {
        const cx = Math.floor(pos.x / CELL);
        const cz = Math.floor(pos.z / CELL);
        for (let dx = -1; dx <= 1; dx++)
          for (let dz = -1; dz <= 1; dz++) {
            const cell = cellAt(cx + dx, cz + dz);
            if (bamboo) cell.bamboo++;
            else {
              cell.leaves++;
              if (!tag?.includes('shrub')) cell.crowns.push(pos.x, pos.y, pos.z);
            }
          }
      }
      if (kind !== 'campfire') continue;
      put('camps', camps.length, pos.x, pos.z, pos.x, pos.z, SOUNDS.campfire.reach);
      camps.push(pos.x, pos.y, pos.z);
    }
    return cells;
  }
}

/** A small whole number (the world lies within 32 km), so that a question makes no garbage. */
const key = (cx: number, cz: number): number => (cx + 1024) * 2048 + cz + 1024;
