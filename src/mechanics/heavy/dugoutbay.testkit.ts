// THE BLUE KNIGHT's BAY, a bench (imported by dugoutbay.r1 … r6.test.ts only): the real player and his real kit against the real knight in the
// hidden dugout of the finished journey, seed 1 (row 6: seeds 1, 2 and 3). It measures; nothing here is tuned until a row passes.
//
// THE PLAYER is `decent` of bots.ts (0.25 s ± 0.04 to react, 20 % of the warnings missed). bots.ts keeps his decisions inside `fight`, on flat ground,
// so they are copied here (`decent`; the places are named), with three things more:
//  (1) a roll or a step that would end against rock is replaced by the best other direction;
//  (2) he walks a way, and answers warnings on it;
//  (3) he rolls through the knight where that is his way.
// ROW 6 asks for more (`DecentOptions`, `Pass`): the sprint key held, a roll planned for the moment he passes the knight, or no roll at all.
// He looks at the knight and moves by the stick: any direction, not the eight of the keys.
//
// THE COPIED LEVEL has no hunts, but keeps THE GROWTH THE FOREST'S HUNT LAYS BEFORE THE GAP (`ownGrowths`): the real player has it on his way out, so
// every row has it. Only where the built level has none there does row 5 lay a test patch (`grown`).
import type { Action, Actor, EnemySpawn, Growth, InputState, Level } from '../../core/contract';
import { FIXED_DT, MAX_WALK_SLOPE_DEG } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, distXZ, forwardFromYaw, rightFromYaw, type Rng, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { buildJourney } from '../../world/ascent/journey';
import { DUGOUT_OF, DUGOUT_PIECES } from '../../world/dugout';
import { DUGOUT } from '../../world/dugoutOn';
import { createCombatKit } from '../combat';
import { createPlayer, type Player } from '../player';
import { denseDepth } from '../shared/growth';
import { yawToward } from '../shared/targeting';
import { COMBAT, HEAVY, MOVE, PLAYER } from '../shared/tuning';
import { aimed } from './bots';
import { HEAVY_AI, HEAVY_V2, type HeavyActor } from './heavy';
import { createHeavy } from './index';

export const ON = true; // (a bench, never merged as it is)
export const T = 2_700_000;
export const DT = FIXED_DT;
/** health he may lose from a player he cannot reach or does not see (the Lead's bar) */
export const LOSS_BAR = 24;

export interface XZ { x: number; z: number }
export const say = (row: string, text: string): void => console.log(`[bay] ${row}: ${text}`);
export const show = (q: XZ): string => `(${q.x.toFixed(1)}, ${q.z.toFixed(1)})`;
export const med = (a: readonly number[]): number => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : NaN;
};
export const counts = (o: Record<string, number>, digits = 0): string => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v.toFixed(digits)}`).join(', ') || 'nothing';
const flat = (a: XZ, b: XZ): number => Math.hypot(a.x - b.x, a.z - b.z);
const unit = (a: XZ, b: XZ): XZ => {
  const l = flat(a, b);
  return l < 1e-6 ? { x: 0, z: 1 } : { x: (b.x - a.x) / l, z: (b.z - a.z) / l };
};
const dot = (a: XZ, b: XZ): number => a.x * b.x + a.z * b.z;
const DIRS: readonly XZ[] = Array.from({ length: 16 }, (_, i) => ({ x: Math.sin((i * Math.PI) / 8), z: Math.cos((i * Math.PI) / 8) }));

// ---------------------------------------------------------------- the place
export const GAP = { x0: -54, x1: -48 };
export const FIND_SPOT: XZ = { x: -68.7, z: 648 };
/** the middle of the bay's floor, x -66 … -53 */
export const MIDDLE: XZ = { x: -59.5, z: 648 };
/** out of the gap, north round the hump, to the maze's dead end D5 */
export const WAY: readonly XZ[] = [[-48, 648], [-46, 650], [-44, 653], [-42.8, 654.2], [-39.5, 654.2], [-37, 650]].map(([x, z]) => ({ x, z }));
export const D5: XZ = WAY[WAY.length - 1];
/** the way's place at this x; past its end, D5's own z */
export function wayAt(x: number): XZ {
  for (let i = 0; i + 1 < WAY.length; i++) {
    const [a, b] = [WAY[i], WAY[i + 1]];
    if (x >= a.x && x <= b.x) return { x, z: a.z + ((b.z - a.z) * (x - a.x)) / (b.x - a.x) };
  }
  return { x, z: x < WAY[0].x ? WAY[0].z : D5.z };
}
/** points along the way, `step` m apart */
export function wayPoints(step: number): XZ[] {
  const out: XZ[] = [];
  let left = 0;
  for (let i = 0; i + 1 < WAY.length; i++) {
    const [a, b] = [WAY[i], WAY[i + 1]];
    const l = flat(a, b), u = unit(a, b);
    let s = left;
    for (; s < l; s += step) out.push({ x: a.x + u.x * s, z: a.z + u.z * s });
    left = s - l;
  }
  return [...out, { ...D5 }];
}

export interface Bay {
  /** as built, hunts and all */
  full: Level;
  /** the copy with the knight alone, no hunts (their growth stays), no checkpoints */
  level: Level;
  knight: EnemySpawn;
  find: Vec3;
  floor: number;
  ground: Ground;
}
const made = new Map<number, Bay>();
/** built once per file and level seed */
export function bay(seed = 1): Bay {
  const have = made.get(seed);
  if (have) return have;
  const was = DUGOUT.on;
  DUGOUT.on = true;
  let full: Level;
  try {
    full = buildJourney(seed);
  } finally {
    DUGOUT.on = was;
  }
  const rec = DUGOUT_OF.get(full);
  if (!rec) throw new Error('the journey was built without its dugout');
  const knight = full.spawns.enemies.find((e) => e.id === rec.knight.id);
  const find = full.finds?.find((f) => f.id === rec.find)?.pos;
  if (!knight || !find) throw new Error('no knight or no find in the finished level');
  const level: Level = { ...full, solids: [...full.solids], zones: [...full.zones], spawns: { ...full.spawns, enemies: [knight] }, checkpoints: [], barredGates: [], hunts: [], growths: [...(full.growths ?? []), ...ownGrowths(full)] };
  const ground = new Ground(level);
  const b: Bay = { full, level, knight, find, floor: ground.ph.terrainHeight(MIDDLE.x, MIDDLE.z), ground };
  made.set(seed, b);
  return b;
}

// ---------------------------------------------------------------- the ground he can walk on, and ways over it
const CELL = 0.5;
const X0 = -73, Z0 = 639, NX = 81, NZ = 41;
export class Ground {
  readonly ph: PhysicsWorld;
  private readonly open = new Uint8Array(NX * NZ);
  constructor(level: Level) {
    this.ph = new PhysicsWorld(level);
    for (let i = 0; i < NX * NZ; i++) this.open[i] = this.free(this.x(i), this.z(i)) ? 1 : 0;
  }
  private x(i: number): number {
    return X0 + (i % NX) * CELL;
  }
  private z(i: number): number {
    return Z0 + Math.floor(i / NX) * CELL;
  }
  /** can his middle be here: ground he walks on, and no solid in his body's way (as `walkable` in dugout.test.ts) */
  free(x: number, z: number): boolean {
    if (this.ph.terrain.slopeDeg(x, z) > MAX_WALK_SLOPE_DEG) return false;
    const y = this.ph.terrainHeight(x, z) + 0.05;
    return !this.ph.querySolids(box3(x - 0.35, y, z - 0.35, x + 0.35, y + 1.7, z + 0.35)).length;
  }
  /** m of free ground from here along `d`, at most `max` */
  clear(q: XZ, d: XZ, max: number): number {
    for (let s = 0.25; s <= max + 1e-9; s += 0.25) if (!this.free(q.x + d.x * s, q.z + d.z * s)) return s - 0.25;
    return max;
  }
  /** a free place within `r` of `q`, by chance */
  near(q: XZ, rng: Rng, r: number): XZ {
    for (let i = 0; i < 40; i++) {
      const p = { x: q.x + rng.range(-r, r), z: q.z + rng.range(-r, r) };
      if (this.free(p.x, p.z)) return p;
    }
    return { x: q.x, z: q.z };
  }
  /** the open cell nearest to `q`, within 1.5 m; -1: none */
  private cell(q: XZ): number {
    let best = -1, bd = 1.5;
    const ci = Math.round((q.x - X0) / CELL), cj = Math.round((q.z - Z0) / CELL);
    for (let j = Math.max(0, cj - 3); j <= Math.min(NZ - 1, cj + 3); j++)
      for (let i = Math.max(0, ci - 3); i <= Math.min(NX - 1, ci + 3); i++) {
        const c = j * NX + i, d = Math.hypot(this.x(c) - q.x, this.z(c) - q.z);
        if (this.open[c] && d < bd) (bd = d), (best = c);
      }
    return best;
  }
  /** what every cell is from `goal`, m; ground in the knight's reach counts as farther, ground in his body as very far.
   *  `side`: he means to pass him on the north (1, greater z) or the south (-1): the other side of him counts as farther still */
  field(goal: XZ, knight: XZ | null, side?: 1 | -1): Float64Array {
    const f = new Float64Array(NX * NZ).fill(Infinity);
    const from = this.cell(goal);
    if (from < 0) return f;
    const cost = (c: number): number => {
      if (!knight) return 1;
      const d = Math.hypot(this.x(c) - knight.x, this.z(c) - knight.z);
      const wrong = side !== undefined && d < 3.2 && (this.z(c) - knight.z) * side < -0.3 ? 6 : 0;
      return wrong + (d < 0.95 ? 25 : d < 3.2 ? 1 + (4 * (3.2 - d)) / 2.25 : 1);
    };
    // (a heap of [distance, cell])
    const heap: [number, number][] = [[0, from]];
    f[from] = 0;
    const push = (v: [number, number]) => {
      let i = heap.push(v) - 1;
      while (i > 0 && heap[(i - 1) >> 1][0] > heap[i][0]) {
        const j = (i - 1) >> 1;
        [heap[i], heap[j]] = [heap[j], heap[i]];
        i = j;
      }
    };
    const pop = (): [number, number] => {
      const top = heap[0], last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ; ) {
          let m = i;
          for (const j of [2 * i + 1, 2 * i + 2]) if (j < heap.length && heap[j][0] < heap[m][0]) m = j;
          if (m === i) break;
          [heap[i], heap[m]] = [heap[m], heap[i]];
          i = m;
        }
      }
      return top;
    };
    while (heap.length) {
      const [d, c] = pop();
      if (d > f[c]) continue;
      for (const [q, l] of this.beside(c)) {
        const v = d + l * CELL * cost(q);
        if (v < f[q]) (f[q] = v), push([v, q]);
      }
    }
    return f;
  }
  private beside(c: number): [cell: number, cells: number][] {
    const i = c % NX, j = Math.floor(c / NX), out: [number, number][] = [];
    const at = (a: number, b: number) => (a >= 0 && a < NX && b >= 0 && b < NZ && this.open[b * NX + a] ? b * NX + a : -1);
    for (const a of [-1, 0, 1])
      for (const b of [-1, 0, 1]) {
        const q = a || b ? at(i + a, j + b) : -1;
        if (q < 0 || (a && b && (at(i + a, j) < 0 || at(i, j + b) < 0))) continue;
        out.push([q, a && b ? Math.SQRT2 : 1]);
      }
    return out;
  }
  /** the direction to walk in now, and how near the next 4 m of the way come to the knight */
  way(q: XZ, goal: XZ, f: Float64Array, knight: XZ | null): { dir: XZ; pass: number } {
    let c = this.cell(q);
    const path: XZ[] = [];
    while (c >= 0 && path.length < 8) {
      let next = c;
      for (const [b] of this.beside(c)) if (f[b] < f[next]) next = b;
      if (next === c) break;
      c = next;
      path.push({ x: this.x(c), z: this.z(c) });
    }
    let to: XZ = path[0] ?? goal;
    for (const p of path.slice(0, 5)) {
      if (this.clear(q, unit(q, p), flat(q, p)) < flat(q, p) - 0.01) break;
      to = p;
    }
    return { dir: unit(q, to), pass: knight ? Math.min(...path.map((p) => flat(p, knight)), Infinity) : Infinity };
  }
}

// ---------------------------------------------------------------- one try
/** 2 s in which a direction is held and he stays within 0.3 m (let go for a moment does not count as letting go) */
function stuckMeter(): { feed(q: XZ, held: boolean): void; list: string[] } {
  let at: XZ | null = null, n = 0, off = 0;
  const list: string[] = [];
  return {
    list,
    feed(q, held) {
      off = held ? 0 : off + 1;
      if (!at || off > 6 || flat(q, at) >= 0.3) (at = { x: q.x, z: q.z }), (n = 0);
      else if (held && ++n === 120) list.push(show(q));
    },
  };
}
export interface Stats {
  /** hearts he lost, and by which blow */
  hearts: number;
  heartsBy: Record<string, number>;
  /** blows the knight began */
  blows: number;
  /** health the knight lost, by the hit's kind and what he was doing */
  lost: number;
  lostBy: Record<string, number>;
  /** hits on him that his guard turned away */
  turned: number;
  /** s the player's middle was in the gap */
  gap: number;
  /** when he first became alert, why, and how far the player was then (feet to feet; in plan) */
  woke: { t: number; why: string; far: number; plan: number; up: number } | null;
  /** s he had the player in his sight */
  saw: number;
  /** s the player was hidden */
  hid: number;
  /** centre to centre in plan */
  least: number;
  most: number;
  /** the farthest east he stood on his feet within his leash, and at all (a lunge carries him over it) */
  eastFeet: XZ;
  eastAny: XZ;
  /** s in each of his states */
  doing: Record<string, number>;
  /** the game put the player back */
  returned: string[];
  stuckPlayer: string[];
  stuckKnight: string[];
}
export interface Bench {
  sim: Sim;
  p: Player;
  h: HeavyActor;
  s: Stats;
  ground: Ground | null;
  step(i?: InputState): void;
  /** s of the simulation since the try began */
  t(): number;
}
export interface TryOptions {
  level: Level;
  knight: EnemySpawn;
  /** the walkable ground of the level; null: open ground */
  ground: Ground | null;
  at: XZ;
  hearts?: number;
  /** he stands here instead of at his post (his leash still counts from the post) */
  knightAt?: XZ;
  /** he knows of the player from the start */
  awake?: boolean;
  fire?: boolean;
  /** nobody there: to find ways with the player alone */
  empty?: boolean;
}
type Inside = { seen: boolean; wish: XZ };
export function begin(o: TryOptions): Bench {
  const sim = new Sim(o.level);
  const kit = createCombatKit();
  const y = (q: XZ) => sim.physics.terrainHeight(q.x, q.z);
  const k = o.knightAt ?? o.knight.pos;
  const p = createPlayer({ spawn: { ...o.at, y: y(o.at) }, yaw: Math.atan2(k.x - o.at.x, k.z - o.at.z), combat: kit.combat, maxHp: o.hearts ?? PLAYER.hearts.start, autoRespawn: false });
  if (o.fire) p.grantAbility('fire');
  sim.add(p); // player FIRST
  const h = createHeavy(o.knight, o.level, { shuriken: kit.shuriken }) as unknown as HeavyActor;
  if (o.knightAt) {
    h.pos = { ...o.knightAt, y: y(o.knightAt) };
    h.yaw = yawToward(h.pos, p.pos);
  }
  sim.add(h);
  if (o.empty) h.retire(sim.context(emptyInput(), DT));

  const s: Stats = { hearts: 0, heartsBy: {}, blows: 0, lost: 0, lostBy: {}, turned: 0, gap: 0, woke: null, saw: 0, hid: 0, least: Infinity, most: 0, eastFeet: { ...k }, eastAny: { ...k }, doing: {}, returned: [], stuckPlayer: [], stuckKnight: [] };
  const add = (r: Record<string, number>, key: string, v: number) => void (r[key] = (r[key] ?? 0) + v);
  let before = 'none';
  sim.events.on('playerDamaged', (e) => {
    s.hearts += e.amount;
    add(s.heartsBy, h.debug().attack ?? 'something else', e.amount);
  });
  sim.events.on('playerReturned', (e) => void s.returned.push(`${e.reason} at ${sim.time.toFixed(1)} s`));
  sim.events.on('enemyTelegraph', (e) => void (e.enemyId === h.id && s.blows++));
  sim.events.on('hit', (e) => void (e.targetId === h.id && add(s.lostBy, `${e.kind} (${before === 'none' ? 'neutral' : before})`, e.damage)));
  sim.events.on('deflect', (e) => void (e.targetId === h.id && s.turned++));
  sim.events.on('awareness', (e) => {
    if (e.enemyId !== h.id || e.level !== 'alert' || s.woke) return;
    const plan = distXZ(p.pos, h.pos), up = p.pos.y - h.pos.y;
    s.woke = { t: sim.time, why: e.reason ?? '?', far: Math.hypot(plan, up), plan, up };
  });
  const [meP, meK] = [stuckMeter(), stuckMeter()];
  s.stuckPlayer = meP.list;
  s.stuckKnight = meK.list;
  const ofLeash = HEAVY.guardLeash + 0.05;
  const step = (i: InputState = emptyInput()): void => {
    before = h.debug().action;
    sim.step(i, DT);
    if (o.empty) return;
    const inside = h as unknown as Inside;
    const now = h.debug().action, d = distXZ(p.pos, h.pos);
    s.lost = h.maxHp() - h.hp();
    if (!h.alive() || !p.alive()) return;
    if (p.pos.x > GAP.x0 && p.pos.x < GAP.x1) s.gap += DT;
    if (inside.seen) s.saw += DT;
    if (p.stealth().hidden) s.hid += DT;
    s.least = Math.min(s.least, d);
    s.most = Math.max(s.most, d);
    add(s.doing, now === 'none' ? h.awareness() : now, DT);
    if (h.pos.x > s.eastAny.x) s.eastAny = { x: h.pos.x, z: h.pos.z };
    if (now === 'none' && h.pos.x > s.eastFeet.x && flat(h.pos, o.knight.pos) <= ofLeash) s.eastFeet = { x: h.pos.x, z: h.pos.z };
    meP.feed(p.pos, Math.hypot(i.move.x, i.move.y) > 0.1);
    meK.feed(h.pos, now === 'none' && Math.hypot(inside.wish.x, inside.wish.z) > 0.3);
  };
  // (as the other benches: one step to stand on the ground, then he is told)
  step();
  if (o.awake && !o.empty) h.notice(sim.context(emptyInput(), DT), { ...p.pos }, 'group');
  return { sim, p, h, s, ground: o.ground, step, t: () => sim.time };
}

/** he looks at the knight and moves along `dir` in the world; `slow`: the stick less than half out (a walk) */
export function press(b: Bench, dir: XZ | null, pressed: Action[] = [], down: Action[] = [], slow = false): InputState {
  const i = aimed(b.p, b.h, down, pressed);
  const [f, r] = [forwardFromYaw(i.cameraYaw), rightFromYaw(i.cameraYaw)];
  const l = dir ? Math.hypot(dir.x, dir.z) : 0;
  const k = l < 1e-6 ? 0 : (slow ? 0.45 : 1) / l;
  i.move = dir ? { x: dot(dir, r) * k, y: dot(dir, f) * k } : { x: 0, y: 0 };
  return i;
}

// ---------------------------------------------------------------- the decent player
/** s he waits before a knight who bars the way and opens nothing; then he goes past him all the same */
const PATIENCE = 4;
const GOES_FOR = 1.5;
/** m: a roll is about 3.8 m; one with less free ground than `ROLL_ROOM` ends against rock */
const ROLL = 3.8;
const ROLL_ROOM = 3;

/** HOW HE PASSES THE KNIGHT (row 6): he does not wait before him, he runs on and rolls */
export interface Pass {
  /** m before the knight, along the line to his goal, at which the roll begins */
  at: number;
  /** the side of him he takes: 1 north (greater z), -1 south */
  side: 1 | -1;
  /** he has rolled for this pass (again possible once the knight is well before him again) */
  rolled: boolean;
}
export interface DecentOptions {
  /** the sprint key is held from his first step to his last (the action 'sprint': held Shift would begin with a roll) */
  sprint?: boolean;
  /** THE CONTROL: the dodge key is never pressed; where he would have rolled he only runs */
  noRoll?: boolean;
}
export interface Decent {
  act(): InputState;
  /** null: he passes the knight as in rows 1 to 5, waiting for his blow first */
  pass: Pass | null;
  /** where he is going; null: he fights */
  goal: XZ | null;
  /** fighting, he does not leave this ground */
  stay: ((q: XZ) => boolean) | null;
}
export function decent(b: Bench, rng: Rng, o: DecentOptions = {}): Decent {
  const { p, h, sim } = b;
  const g = b.ground;
  // (bots.ts `fight`: LEAD, the warnings, the reaction and the misses)
  const LEAD = Math.ceil(MOVE.dodgeIFrameStart / DT) + 1;
  const tells: { t: number; kind: string; dur: number; miss: boolean; react: number }[] = [];
  sim.events.on('enemyTelegraph', (e) => {
    if (e.enemyId === h.id) tells.push({ t: sim.time, kind: e.kind, dur: e.duration, miss: rng.next() < 0.2, react: 0.25 + rng.range(-0.04, 0.04) });
  });
  let n = 0, holdCharge = 0, lastAtk = -99, sidestepUntil = -1, sideSign = 1, waited = 0, goUntil = -1;
  let field: Float64Array | null = null, fieldFor: XZ | null = null, fieldAt = 0;
  const room = (d: XZ, max: number) => (g ? g.clear(p.pos, d, max) : max);
  const allowed = (d: XZ) => me.goal !== null || !me.stay || me.stay({ x: p.pos.x + d.x * 0.5, z: p.pos.z + d.z * 0.5 });
  /** (1) a step: as wished, or the nearest other direction with ground before it */
  const step = (d: XZ): XZ | null => {
    const ok = (q: XZ) => room(q, 0.5) >= 0.5 && allowed(q);
    if (ok(d)) return d;
    const other = DIRS.filter((q) => dot(q, d) > -0.2 && ok(q)).sort((a, c) => dot(c, d) - dot(a, d))[0];
    return other ?? null;
  };
  /** (1) a roll: the first wished one with room, or the best other: far, near the first wish, and on his way */
  const roll = (wishes: readonly XZ[], on: XZ | null): XZ => {
    const fits = wishes.find((d) => room(d, ROLL) >= ROLL_ROOM);
    if (fits) return fits;
    const worth = (d: XZ) => room(d, ROLL) + dot(d, wishes[0]) + (on ? dot(d, on) : 0);
    return DIRS.map((d) => ({ d, v: worth(d) })).reduce((a, c) => (c.v > a.v ? c : a)).d;
  };
  /** out of the thrust's lane: to the right, to the left, or wherever takes him farthest across it */
  const aside = (to: XZ, right: XZ, on: XZ | null): XZ => {
    const left = { x: -right.x, z: -right.z };
    const fits = [right, left].find((d) => room(d, ROLL) >= ROLL_ROOM);
    if (fits) return fits;
    const k = distXZ(p.pos, h.pos);
    const worth = (d: XZ) => {
      const r = room(d, ROLL);
      const across = Math.abs(dot(d, right)) * r;
      const past = dot(d, to) * r > k; // (through him and behind him: no blade there)
      return 2 * Math.min(1.5, across) + (past ? 2 : 0) + (on ? 0.4 * dot(d, on) : 0) - 0.5 * (ROLL - r);
    };
    return DIRS.map((d) => ({ d, v: worth(d) })).reduce((a, c) => (c.v > a.v ? c : a)).d;
  };
  const way = (): { dir: XZ; pass: number } | null => {
    if (!me.goal) return null;
    const k = h.alive() ? h.pos : null;
    if (!g) return { dir: unit(p.pos, me.goal), pass: Infinity };
    if (!field || fieldFor !== me.goal || n - fieldAt >= 6) (field = g.field(me.goal, k, me.pass?.side)), (fieldFor = me.goal), (fieldAt = n);
    return g.way(p.pos, me.goal, field, k);
  };

  const me: Decent = {
    goal: null,
    stay: null,
    pass: null,
    act: () => {
      n++;
      const now = sim.time, w = way(), on = w?.dir ?? null;
      const dist = distXZ(p.pos, h.pos), to = unit(p.pos, h.pos), back = { x: -to.x, z: -to.z };
      const right = rightFromYaw(yawToward(p.pos, h.pos));
      const d = h.debug();
      // THE WARNING (bots.ts `policy`, "the most urgent tell"): cleave: sidestep; sweep and pommel: roll through; thrust: roll sideways
      const urgent = h.alive() ? tells.filter((t) => !t.miss && now - t.t >= t.react && now - t.t < t.dur + 0.3).sort((a, c) => a.t + a.dur - (c.t + c.dur))[0] : undefined;
      if (urgent) {
        const left = urgent.dur - (now - urgent.t);
        holdCharge = 0;
        if (urgent.kind === 'slam' && left > -0.15) {
          const side = (k: number): XZ => ({ x: right.x * k, z: right.z * k });
          if (sidestepUntil < now) {
            sidestepUntil = now + left + 0.15;
            sideSign = n % 2 ? 1 : -1;
            // (1) not into the rock: the other side, if there is more room
            if (room(side(sideSign), 1.5) < 1.5 && room(side(-sideSign), 1.5) > room(side(sideSign), 1.5)) sideSign = -sideSign;
          }
          return press(b, side(sideSign));
        }
        const dodging = p.motor.mode === 'dodge';
        if (left > 0) {
          if (left <= LEAD * DT && !dodging) {
            // (3) through him, unless his own way leads away from him
            if (urgent.kind === 'sweep' || urgent.kind === 'slash') return press(b, roll(on && dot(on, to) < 0 ? [on, to] : [to], on), ['dodge']);
            if (urgent.kind === 'thrust') return press(b, aside(to, right, on), ['dodge']);
          }
          // (2) on his way he walks on, but not towards the blade
          if (on && (dist > 8 || dot(on, to) < 0.2)) return press(b, on);
          return press(b, dist < 3 ? step(back) : null);
        }
      }
      const open = h.alive() && (d.action === 'recover' || d.action === 'stagger');
      if (w && on && me.goal && me.pass) {
        // PAST HIM, as planned: on at his pace, and one roll along his way at the chosen distance
        const pass = me.pass, ahead = dot(unit(p.pos, me.goal), { x: h.pos.x - p.pos.x, z: h.pos.z - p.pos.z });
        if (ahead > pass.at + 1) pass.rolled = false;
        // (only when the game will take the press: on his feet, and the last roll's cooldown over)
        if (!o.noRoll && h.alive() && !pass.rolled && dist < 6 && ahead > 0 && ahead <= pass.at && p.motor.mode === 'ground' && p.body.dodgeCd <= 0) {
          pass.rolled = true;
          return press(b, roll([on], on), ['dodge']);
        }
        return press(b, on);
      }
      if (w && on) {
        // HIS WAY. A knight who stands across it is met as bots.ts meets one: at 2.4 to 3 m, until he has struck. Then past him
        if (h.alive() && h.awareness() === 'alert' && !open && w.pass < 2.4 && dot(on, to) > 0 && dist < 6 && now > goUntil) {
          if (dist <= 3.4) waited += DT;
          if (waited < PATIENCE) return press(b, dist > 3 ? on : dist < 2.4 ? step(back) : null);
          goUntil = now + GOES_FOR;
        }
        waited = 0;
        return press(b, on);
      }
      // THE FIGHT (bots.ts, "punish": from behind in his recovery, from anywhere in his stagger; else at arm's length)
      if (open) {
        if (d.action === 'recover' && h.inFront(p.pos)) {
          const side = Math.sin(Math.atan2(p.pos.x - h.pos.x, p.pos.z - h.pos.z) - h.yaw) >= 0 ? 1 : -1;
          return press(b, step(unit(p.pos, { x: h.pos.x + Math.sin(h.yaw + side * 2.4) * 1.4, z: h.pos.z + Math.cos(h.yaw + side * 2.4) * 1.4 })), [], ['sprint']);
        }
        if (dist > 1.9) return press(b, step(to));
        const left = d.action === 'stagger' ? HEAVY.staggerTime - d.actionT : (d.attack === 'cleave' ? HEAVY.cleave.recover : d.attack === 'thrust' ? HEAVY_V2.thrust.cut.recover : HEAVY.sweep.recover) - d.actionT;
        if (holdCharge > 0) {
          holdCharge += DT;
          if (holdCharge < 0.95 && left >= 0.25) return press(b, null, [], ['attack']);
          holdCharge = 0;
          return press(b, null);
        }
        if (d.action === 'recover' && d.poise <= 40 && left >= 1.1) {
          holdCharge = DT;
          return press(b, null, ['attack']);
        }
        if (n - lastAtk >= 9) {
          lastAtk = n;
          return press(b, null, ['attack']);
        }
        return press(b, null);
      }
      holdCharge = 0;
      if (!h.alive()) return press(b, null);
      return press(b, dist > 3 ? step(to) : dist < 2.4 ? step(back) : null);
    },
  };
  if (!o.sprint && !o.noRoll) return me;
  // THE KEYS of row 6, laid over whatever he decided
  const act = me.act;
  let held = 0;
  me.act = () => {
    const i = act();
    if (o.sprint) (i.down.sprint = true), (i.pressed.sprint = held === 0), (i.held.sprint = held += DT);
    if (o.noRoll) (i.pressed.dodge = false), (i.down.dodge = false), (i.held.dodge = 0);
    return i;
  };
  return me;
}

/** he runs at the knight and strikes as soon as he can, and answers nothing */
export function striker(b: Bench): () => InputState {
  const { p, h, ground: g } = b;
  let n = 0, last = -99, field: Float64Array | null = null, at = 0;
  return () => {
    n++;
    const d = distXZ(p.pos, h.pos), to = unit(p.pos, h.pos);
    const strike = (): Action[] => (n - last >= 9 ? ((last = n), ['attack']) : []);
    // (in the air over him the same key is the drop attack)
    if (!p.body.grounded) return press(b, to, d < 4 && p.pos.y > h.pos.y + 0.5 ? strike() : []);
    if (d <= 2.2) return press(b, null, strike());
    if (!g || d < 3) return press(b, to);
    if (!field || n - at >= 12) (field = g.field(h.pos, null)), (at = n);
    return press(b, g.way(p.pos, h.pos, field, null).dir);
  };
}

// ---------------------------------------------------------------- rows 2 and 5: he stands and shoots
export type Weapon = 'shurikens, pouch 3' | 'shurikens, pouch 7' | 'Ink Fire';
export const WEAPONS: readonly Weapon[] = ['shurikens, pouch 3', 'shurikens, pouch 7', 'Ink Fire'];
function withPouch<Q>(n: number, f: () => Q): Q {
  const c = COMBAT as unknown as { shurikenMax: number };
  const was = c.shurikenMax;
  c.shurikenMax = n;
  try {
    return f();
  } finally {
    c.shurikenMax = was;
  }
}
/** can a throw from here reach the knight at his post: chest to chest */
export function clearLine(at: XZ): boolean {
  const { ground, knight } = bay();
  return ground.ph.lineOfSight({ ...at, y: ground.ph.terrainHeight(at.x, at.z) + 1.02 }, { x: knight.pos.x, y: ground.ph.terrainHeight(knight.pos.x, knight.pos.z) + HEAVY.height * 0.6, z: knight.pos.z });
}
export interface Stand {
  s: Stats;
  t: number;
  died: boolean;
  fell: boolean;
  shots: number;
  /** a blow of his landed, or he came within the reach of his cuts */
  reached: boolean;
  /** health he had lost when he first did */
  lostBefore: number;
}
/** one minute on the spot, looking at the knight, everything thrown as fast as the game lets him. Nothing in it is left to chance */
export function stand(level: Level, at: XZ, weapon: Weapon, awake: boolean, seconds = 60): Stand {
  return withPouch(weapon === 'shurikens, pouch 3' ? 3 : weapon === 'shurikens, pouch 7' ? 7 : COMBAT.shurikenMax, () => {
    const b = begin({ level, knight: bay().knight, ground: bay().ground, at, awake, fire: weapon === 'Ink Fire' });
    let shots = 0, reached = false, lostBefore = 0, n = 0;
    b.sim.events.on('throw', (e) => void (e.ownerId === b.p.id && shots++));
    while (b.t() < seconds && b.p.alive() && b.h.alive()) {
      n++;
      // (R down on every other step: a tap is let go before the next one)
      b.step(press(b, null, weapon !== 'Ink Fire' ? ['throw'] : n % 2 ? ['ability2'] : []));
      if (!reached && (b.s.hearts > 0 || b.s.least <= HEAVY_AI.closeRange)) reached = true;
      if (!reached) lostBefore = b.s.lost;
    }
    return { s: b.s, t: b.t(), died: !b.p.alive(), fell: !b.h.alive(), shots, reached, lostBefore };
  });
}
export function standText(r: Stand): string {
  const { s } = r;
  return (
    `he loses ${s.lost.toFixed(1)}${r.fell ? ' AND FALLS' : ''} (${counts(s.lostBy, 1)}; ${s.turned} turned away) to ${r.shots} shots in ${r.t.toFixed(0)} s` +
    `; ${s.least.toFixed(1)} to ${s.most.toFixed(1)} m apart; he ${r.reached ? `reaches the player (${r.lostBefore.toFixed(1)} lost before that), who loses ${s.hearts} hearts${r.died ? ' and dies' : ''}` : 'never reaches the player'}` +
    `; he ${s.saw > 0 ? `sees him for ${s.saw.toFixed(1)} s` : 'never sees him'}; ${s.woke ? `alert at ${s.woke.t.toFixed(1)} s (${s.woke.why})` : 'never alert'}` +
    `${s.stuckKnight.length ? `; THE KNIGHT STUCK at ${s.stuckKnight[0]}` : ''}`
  );
}

// ---------------------------------------------------------------- row 5: the growth
export const depthAt = (level: Level, ph: PhysicsWorld, q: XZ): number => denseDepth({ level, physics: ph }, { ...q, y: ph.terrainHeight(q.x, q.z) });
/** THE GROWTH OF THE LEVEL'S HUNTS (`denseOffTrail`) as `Level.growths` entries: the contract's growth with nobody hunting in it, read by the same
 *  code as a hunt's, shape for shape: bounds, trails, clearings, and its glades as clearings */
function ownGrowths(full: Level): Growth[] {
  let id = Math.max(0, ...(full.growths ?? []).map((q) => q.id));
  return (full.hunts ?? [])
    .filter((q) => q.denseOffTrail)
    .map((q) => ({
      id: ++id,
      bounds: q.bounds,
      trails: q.trails,
      ...(q.trailHalf === undefined ? {} : { trailHalf: q.trailHalf }),
      clearings: [...(q.clearings ?? []), ...(q.glades ?? [])].map(({ pos, radius }) => ({ pos, radius })),
    }));
}
/** the growth of row 5: the level's own, which the copy has already, or a test patch over x -47.5 … -40 where it has next to none */
export function grown(): { level: Level; own: boolean; how: string } {
  const { full, level, ground } = bay();
  const spots = wayPoints(0.5).filter((q) => q.x >= -47.5 && q.x <= -41.5);
  const share = spots.filter((q) => depthAt(full, ground.ph, q) > 0).length / spots.length;
  const part = `${(100 * share).toFixed(0)} % of the way from x -47.5 to -41.5 lies in the built level's growth`;
  if (share >= 0.5) return { level, own: true, how: `the level's own, as in every row: ${part}` };
  const have = level.growths ?? [];
  const patch: Growth = { id: Math.max(0, ...have.map((q) => q.id)) + 1, bounds: [{ x: -47.5, z: 641 }, { x: -40, z: 641 }, { x: -40, z: 657 }, { x: -47.5, z: 657 }], trails: [] };
  return { level: { ...level, growths: [...have, patch] }, own: false, how: `a test patch x -47.5 … -40, z 641 … 657 without trails beside the level's own: only ${part}` };
}

/** the highest free places on the spur before the gap, 1 m apart, the highest first */
export function spurTops(): Vec3[] {
  const { ground, floor } = bay();
  const spots: Vec3[] = [];
  for (let x = -47; x <= -40.5; x += 0.5)
    for (let z = 641; z <= 652; z += 0.5) {
      const y = ground.ph.terrainHeight(x, z);
      if (y > floor + 1 && y < floor + 4 && ground.free(x, z)) spots.push({ x, y, z });
    }
  const out: Vec3[] = [];
  for (const q of spots.sort((a, c) => c.y - a.y)) if (out.every((s) => flat(s, q) >= 1)) out.push(q);
  return out;
}
export const inBay = (q: XZ): boolean => q.x >= -72 && q.x <= GAP.x0 && q.z >= 641 && q.z <= 655;
export const nearFind = (q: Actor): boolean => flat(q.pos, bay().find) <= 1.2;
export const KNIGHT_POST: XZ = { x: DUGOUT_PIECES.knight.x, z: DUGOUT_PIECES.knight.z };
