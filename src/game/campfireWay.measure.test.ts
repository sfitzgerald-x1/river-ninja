// THE WAY TO THE CAMPFIRE WITH THE BANDIT KING ALIVE, AND THE WATCHMEN AT ITS EDGE (the Mechanics Lead's rows; the user: "if the player sneaks over
// there to do the challenge first, they get the extra pip for the bandit king").
//   1. the way from the Fort shrine: over the toll bridge, round the outside of the fort's south and west walls, in by the lane: sneaking nobody notices him
//   2. the last 30 m, by the lane and by the north-east side, sneaking, running, sprinting: who notices him
//   3. nobody reaches across the ring's edge: (a) the watchmen while he is on it, (b) the three while he fights the watchmen outside it
//   4. the rim is no free way out: (a) a watchman is on him again, (b) the opening's quiet comes once an attempt, (c) hopping over it does not pay
//   5. a figure: how often a fight with the watchmen beside the ring ends up on it by a roll or a shove
//   6. what they see: the ring from the watchmen's places, and those places from the ring's edge
//   7. a trunk is no cover: he stands still behind a cherry north-east of the ring, and the watchman who was on him is on him again
// Seed 1, the three campfire switches on for the build only, 4 hearts, 3 shurikens, no power, everybody alive at his post but the toll gate's keepers: the
// gate is open only once they have fallen. A CONTROL (a level without battles has no edge) shows that a row's measure can see the fault it looks for;
// where it sees nothing either, the row fails as showing nothing. One summary line a row, `CAMPFIRE WAY …`, and up to three runs of what fails.
// MEASURE=1 (RUNS=20) npx vitest run <this file>
import { beforeAll, describe, expect, it } from 'vitest';
import type { Awareness, EnemySpawn, InputState, Level, SimContext } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { boxCenter, forwardFromYaw, Rng, type Box3, type Vec3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import type { BanditDebug } from '../mechanics/bandit';
import { BERSERKER, isBerserker } from '../mechanics/berserker';
import type { BenchEvent } from '../mechanics/combat/bench';
import { beforeBlow, fighterBot, GameEye, senseFor, type Notice } from '../mechanics/combat/fighter';
import { prepareNav, squadFor } from '../mechanics/enemies';
import type { Player } from '../mechanics/player';
import { inp } from '../mechanics/player/testkit';
import { onGround } from '../mechanics/shared/battle';
import type { Health } from '../mechanics/shared/damage';
import type { EnemyActor } from '../mechanics/shared/enemy';
import { denseDepth } from '../mechanics/shared/growth';
import { chestOf } from '../mechanics/shared/targeting';
import { ARCHER, NINJA, STEALTH } from '../mechanics/shared/tuning';
import type { SharedTurn } from '../mechanics/shared/turn';
import { buildJourney } from '../world/ascent/journey';
import { CAMPFIRE_GROUND_ON } from '../world/campfireGround';
import { CAMPFIRE as C, CAMPFIRE_ON, laneD, ringD } from '../world/journey/campfire';
import { CAMPFIRE_FIGHT as F, CAMPFIRE_FIGHT_ON } from '../world/journey/campfireFight';
import { CAMP_WOODS } from '../world/journey/campWoods';
import { SAKURA_MAZE as S } from '../world/journey/sakuraMaze';
import { HeartBattles } from './battles';
import { components } from './registry';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.RUNS ?? 20), T = { timeout: 3_600_000 };
const BERSERKER_ID = F.berserker.id, THREE: readonly number[] = [BERSERKER_ID, ...F.whites.map((w) => w.id)];
const WATCH: readonly number[] = [119, 120], KING = 900;
/** half his width, his height, a step; the steepest rise a metre and the deepest drop his route may take (no landing from under 3 m is heard) */
const R = 0.35, TALL = 1.7, STEP = 0.4, RISE = 1, DROP = 2.5;
/** over somebody's feet: an eye, a chest */
const EYE = NINJA.eyeHeight, CHEST = TALL * 0.6;
/** The strip north-east of the ring where the 10 to 12 cherries stand: the four numbers of `CAMPFIRE.side.area`. Written out here because `CAMPFIRE.side` does
 *  not exist on the commit this file was written on; it is to run on the owner's branch, which has it. If the area changes there, change it here too. */
const SIDE_AREA = { x0: -49, z0: -147, x1: -36.4, z1: -115 } as const;

const ROW = {
  hearts: 4, shurikens: 3,
  /** s: the wait before he sets off is anything up to this: a whole round of the watchman's patrol */
  round: 18,
  /** s one walk may take at the longest */
  walk: { sneak: 240, run: 90, sprint: 90 },
  /** m before him he steers at */
  lead: { sneak: 0.6, run: 0.9, sprint: 1.3 },
  /** m before the ring */
  last: 30,
  /** the fort with its walls and towers, west of the bridge's end: no point of a route may lie in it */
  fort: { x0: -24.35, z0: -162.35, x1: 16, z1: -117.65 },
  /** the route's corners: on the deck, by the river under the fort's south-east tower, outside its south-west one */
  via: { deck: [22, -145], river: [19.5, -165], corner: [-27.5, -164.6] },
  /** where he comes onto the ring from the north-east: m from its middle */
  north: 11,
  /** the stretch of the search for a route */
  area: { x0: -80, z0: -190, x1: 40, z1: -95 },
  stands: 30, fights: 30,
  /** the stair's foot and its landing, which campWoods.ts keeps clear for the watchmen: the nearest to the ring they may be met */
  stair: { 119: [-38, -119.5], 120: [-38, -114] } as Record<number, P2>,
  /** m within which a watchman is on him; s he may take to be so again; m between that and the place he believes him at */
  again: { near: 6, within: 2, known: 1.5, /** s: on him after a crossing; and the longest he may stand idle on the way */ round: 9, idle: 4,
    /** A KNOWN FAULT of the watchman at this one place, by the round rocks (x, z, m round it): he stands there instead of walking round the ring. The Bandit coder traces it; when it is
     *  cured the 9 goes back to 4 (the Mechanics Lead d80af2dd) */
    stands: { at: [-40, -133.8, 2], idle: 9 } },
  /** s between two crossings of the rim, and of the whole comparison */
  hop: { every: 3, whole: 60 },
  /** s of a fight beside the ring at the longest; s after a hit in which leaving his place counts as a shove */
  beside: { most: 60, shove: 0.6 },
  /** row 7: s within which the watchman must be on him again, and s it is watched for; s he may take to get behind the trunk; m between him and its bark;
   *  the nearest the watchman is let come before he goes behind it */
  trunk: { within: 3, watched: 8, reach: 6, gap: 0.2, from: 3.5 },
  /** (the Mechanics Lead 1830e725) `secs` watched behind the great cherry; `idle`: s in which none of the three may fail to begin a blow or come `nearer` m closer to one who stands there;
   *  `still`: s in which each of them, once up, moves `nearer` m or begins a blow while he circles it, and `blow`: s he may go without one begun at him */
  cherry: { secs: 20, idle: 4, nearer: 2, still: 4, blow: 8 },
} as const;
const GAITS = ['sneak', 'run', 'sprint'] as const;
type Gait = (typeof GAITS)[number];
type P2 = readonly [number, number];
type XZ = { x: number; z: number };
type Shut = (x: number, z: number) => boolean;

const flat = (a: XZ, b: XZ) => Math.hypot(a.x - b.x, a.z - b.z);
const yawTo = (a: XZ, b: XZ) => Math.atan2(b.x - a.x, b.z - a.z);
const xz = ([x, z]: P2): XZ => ({ x, z });
const up = (p: Vec3, h: number): Vec3 => ({ x: p.x, y: p.y + h, z: p.z });
const where = (p: XZ) => `(${p.x.toFixed(1)}, ${p.z.toFixed(1)})`;
const s1 = (v: number) => (Number.isFinite(v) ? v.toFixed(1) : '-');
const sum = (v: readonly number[]) => v.reduce((a, b) => a + b, 0);
const med = (v: readonly number[]) => [...v].sort((a, b) => a - b)[Math.floor((v.length - 1) / 2)] ?? NaN;
const least = (v: readonly number[]) => v.reduce((a, b) => Math.min(a, b), Infinity);
const most = (v: readonly number[]) => v.reduce((a, b) => Math.max(a, b), 0);
const times = <A>(make: (n: number) => A, n = RUNS): A[] => Array.from({ length: n }, (_, k) => make(k));
const RING: XZ = xz(C.ring.at);
/** `r` m from the ring's middle; `a`: degrees from east towards north */
const round = (r: number, a: number): XZ => ({ x: RING.x + r * Math.cos((a * Math.PI) / 180), z: RING.z + r * Math.sin((a * Math.PI) / 180) });
const body = (p: Vec3, from = 0): Box3 => ({ min: { x: p.x - R, y: p.y + from, z: p.z - R }, max: { x: p.x + R, y: p.y + TALL, z: p.z + R } });
const inFort: Shut = (x, z) => x > ROW.fort.x0 && x < ROW.fort.x1 && z > ROW.fort.z0 && z < ROW.fort.z1;
const inSide = (p: XZ): boolean => p.x >= SIDE_AREA.x0 && p.x <= SIDE_AREA.x1 && p.z >= SIDE_AREA.z0 && p.z <= SIDE_AREA.z1;
/** one summary line, and up to three runs of whatever failed */
const tell = (row: string, parts: readonly string[], bad: readonly string[] = []): void => {
  console.log(`CAMPFIRE WAY ${row} | ${parts.join(' | ')}${bad.length ? ` | FAILS ${bad.length}` : ''}`);
  for (const q of bad.slice(0, 3)) console.log(`campfire way ${row}: ${q}`);
};

// ------------------------------------------------------------------------------------------------ a way on foot, on the built terrain and solids
interface Node { at: Vec3; g: number; f: number; by: Node | null; done: boolean }
class Ground {
  constructor(readonly ph: PhysicsWorld, private readonly level: Level) {}
  /** One pace from `a` to x/z on his own feet, sneaking: no jump, no climb. Null: there is none. */
  pace(a: Vec3, x: number, z: number): Vec3 | null {
    const g = this.ph.groundHeight(x, z, a.y + STEP), rise = g.y - a.y, q = { x, y: g.y, z };
    if (g.solid?.slideTop || rise < -DROP || rise > (g.solid ? STEP : flat(a, q) * RISE) + 1e-6) return null;
    // (half way at the higher of the two heights: he neither cuts a corner nor falls through a rail)
    const mid = { x: (a.x + x) / 2, y: Math.max(a.y, g.y), z: (a.z + z) / 2 };
    if (!this.stands(q) || !this.ph.isFree(body(mid, STEP))) return null;
    return q;
  }
  private stands(q: Vec3): boolean {
    return this.ph.isFree(body(q, STEP)) && !this.ph.inZone(body(q), 'killVolume') && !this.ph.inZone(body(q), 'deepWater');
  }
  growth(q: Vec3): number {
    return denseDepth({ level: this.level, physics: this.ph }, q);
  }
  depth(q: Vec3): number {
    const w = this.ph.waterAt(q.x, q.z);
    return w ? Math.max(0, w.surfaceY - q.y) : 0;
  }
  /** What a metre here costs: 1 in the open; water, growth and walls at his elbow are gone round where that is not far */
  private dear(q: Vec3): number {
    const d = this.depth(q), wide = body(q, STEP);
    for (const k of ['x', 'z'] as const) (wide.min[k] -= 0.3), (wide.max[k] += 0.3);
    return 1 + (d > 0 ? 1 : 0) + (d > 0.8 ? 5 : 0) + (this.growth(q) > 0 ? 2 : 0) + (this.ph.isFree(wide) ? 0 : 0.5);
  }
  /** The half-metre place nearest to this one where he can stand, on the highest floor not over `y` */
  near(p: XZ, y: number, shut: Shut = () => false): Vec3 | null {
    let best: Vec3 | null = null;
    for (let i = -6; i <= 6; i++) for (let k = -6; k <= 6; k++) {
      const x = Math.round(p.x * 2 + i) / 2, z = Math.round(p.z * 2 + k) / 2, g = this.ph.groundHeight(x, z, y), q = { x, y: g.y, z };
      if (shut(x, z) || g.solid?.slideTop || (best && flat(q, p) >= flat(best, p)) || this.depth(q) > 0.8 || !this.stands(q)) continue;
      best = q;
    }
    return best;
  }
  /** The cheapest way over half-metre places; null: none */
  path(from: Vec3, to: Vec3, shut: Shut): Vec3[] | null {
    const A = ROW.area, heap: Node[] = [], seen = new Map<string, Node>();
    const key = (q: Vec3) => `${Math.round(q.x * 2)},${Math.round(q.z * 2)},${Math.round(q.y * 10)}`;
    const swap = (a: number, b: number) => ([heap[a], heap[b]] = [heap[b], heap[a]]);
    const push = (n: Node) => {
      heap.push(n);
      for (let k = heap.length - 1; k > 0; ) {
        const p = (k - 1) >> 1;
        if (heap[p].f <= heap[k].f) break;
        swap(p, k);
        k = p;
      }
    };
    const pop = (): Node | undefined => {
      const top = heap[0], last = heap.pop();
      if (!last || !heap.length) return top;
      heap[0] = last;
      for (let k = 0; ; ) {
        const [l, r] = [2 * k + 1, 2 * k + 2];
        let m = k;
        if (l < heap.length && heap[l].f < heap[m].f) m = l;
        if (r < heap.length && heap[r].f < heap[m].f) m = r;
        if (m === k) return top;
        swap(m, k);
        k = m;
      }
    };
    push({ at: from, g: 0, f: flat(from, to), by: null, done: false });
    for (let n = pop(); n; n = pop()) {
      if (n.done) continue;
      n.done = true;
      if (flat(n.at, to) < 0.3 && Math.abs(n.at.y - to.y) < 1) {
        const out: Vec3[] = [];
        for (let k: Node | null = n; k; k = k.by) out.push(k.at);
        return out.reverse();
      }
      for (const dx of [-0.5, 0, 0.5]) for (const dz of [-0.5, 0, 0.5]) {
        const [x, z] = [n.at.x + dx, n.at.z + dz];
        if ((!dx && !dz) || x < A.x0 || x > A.x1 || z < A.z0 || z > A.z1 || shut(x, z)) continue;
        const q = this.pace(n.at, x, z);
        if (!q) continue;
        const g = n.g + Math.hypot(dx, dz) * this.dear(q), k = key(q), had = seen.get(k);
        if (had && had.g <= g) continue;
        if (had) had.done = true; // (its place in the heap is passed over)
        const m: Node = { at: q, g, f: g + flat(q, to), by: n, done: false };
        seen.set(k, m);
        push(m);
      }
    }
    return null;
  }
  /** Can he walk straight from one to the other, over ground no worse than at its two ends? */
  private straight(a: Vec3, b: Vec3, shut: Shut): boolean {
    const n = Math.ceil(flat(a, b) / 0.25), worst = Math.max(this.dear(a), this.dear(b));
    let q = a;
    for (let k = 1; k <= n; k++) {
      const [x, z] = [a.x + ((b.x - a.x) * k) / n, a.z + ((b.z - a.z) * k) / n], next = shut(x, z) ? null : this.pace(q, x, z);
      if (!next || this.dear(next) > worst) return false;
      q = next;
    }
    return Math.abs(q.y - b.y) < 0.3;
  }
  /** Only the corners of a way */
  corners(line: readonly Vec3[], shut: Shut): Vec3[] {
    const out = [line[0]];
    for (let i = 0; i < line.length - 1; ) {
      let j = Math.min(line.length - 1, i + 60);
      while (j > i + 1 && !this.straight(line[i], line[j], shut)) j--;
      out.push(line[(i = j)]);
    }
    return out;
  }
}
/** A place at least every metre, for him to steer by */
const paces = (line: readonly Vec3[]): Vec3[] => line.flatMap((b, i) => {
  if (!i) return [b];
  const a = line[i - 1], n = Math.max(1, Math.ceil(flat(a, b)));
  return times((k) => ({ x: a.x + ((b.x - a.x) * (k + 1)) / n, y: a.y + ((b.y - a.y) * (k + 1)) / n, z: a.z + ((b.z - a.z) * (k + 1)) / n }), n);
});
const long = (line: readonly XZ[]) => sum(line.slice(1).map((p, i) => flat(p, line[i])));

describe.skipIf(env.MEASURE !== '1')('the way to the campfire, and the watchmen at its edge', () => {
  let level: Level, land: Ground, ring: readonly Box3[], everybody: EnemySpawn[], kings: ReadonlySet<number>;
  /** the way in from the Fort shrine; the last metres of it; those of the way in from the north-east */
  let fromShrine: Vec3[] = [], byLane: Vec3[] = [], byNorth: Vec3[] = [];
  let overBridge = true, corners: Vec3[] = [];
  /** places outside the ring on its open north-east side, from its one end to the other */
  let mouth: Vec3[] = [];
  /** A way or a place that was not found fails the rows that need it, and no others */
  const need = (line: readonly Vec3[], what: string) => expect(line.length, `this row shows nothing: ${what} was not found (see the first lines)`).toBeGreaterThan(1);
  const attempt = (what: string, find: () => void): void => {
    try { find(); } catch (e) { console.log(`campfire way: ${what} NOT FOUND: ${e instanceof Error ? e.message : String(e)}`); }
  };
  const on = (p: XZ) => onGround(ring, p.x, p.z);
  const post = (id: number) => everybody.find((e) => e.id === id)!;
  const floor = (p: XZ, over = 2.5): Vec3 => ({ x: p.x, y: land.ph.groundHeight(p.x, p.z, land.ph.terrainHeight(p.x, p.z) + over).y, z: p.z });

  beforeAll(() => {
    const switches = [CAMPFIRE_ON, CAMPFIRE_GROUND_ON, CAMPFIRE_FIGHT_ON], was = switches.map((s) => s.on);
    for (const s of switches) s.on = true;
    try { level = buildJourney(1); } finally { switches.forEach((s, i) => (s.on = was[i])); }
    const gate = level.barredGates!.find((g) => g.id === S.gateId)!, keepers = gate.only ?? [];
    everybody = level.spawns.enemies.filter((e) => !keepers.includes(e.id));
    // (his archers, his three at the fire and the two at the stair's foot: whoever is tied to his fort or is of his own group)
    kings = new Set(everybody.filter((e) => e.fortId === 1 || e.groupId === post(KING).groupId).map((e) => e.id));
    for (const id of [KING, 113, 114, 115, 116, 117, 118, ...WATCH]) expect(kings.has(id), `${id} is one of the King's`).toBe(true);
    for (const id of THREE) expect(post(id)?.groupId, `${id} is at the campfire`).toBe(F.group);
    ring = level.battles!.find((b) => b.groupId === F.group)!.ground!;
    land = new Ground(new PhysicsWorld(level), level);
    // (the bars' middle only: their edges touch the posts and the ground)
    const middle = ({ min, max }: Box3): Box3 => {
      const c = boxCenter({ min, max });
      return { min: { x: c.x - 0.05, y: c.y - 0.05, z: c.z - 0.05 }, max: { x: c.x + 0.05, y: c.y + 0.05, z: c.z + 0.05 } };
    };
    for (const b of gate.bar) expect(land.ph.isFree(middle(b)), "the toll gate's bars are up").toBe(true);

    // --- the ways
    const must = (p: XZ, what: string, y = land.ph.terrainHeight(p.x, p.z) + 1, shut: Shut = inFort): Vec3 => {
      const q = land.near(p, y, shut);
      if (!q) throw new Error(`campfire way: nowhere to stand near ${where(p)}, ${what}`);
      return q;
    };
    const way = (points: readonly Vec3[], shut: Shut): Vec3[] | null => {
      const out: Vec3[] = [points[0]];
      for (let i = 1; i < points.length; i++) {
        const leg = land.path(points[i - 1], points[i], shut);
        if (!leg) {
          console.log(`campfire way: no way on foot from ${where(points[i - 1])} to ${where(points[i])}`);
          return null;
        }
        out.push(...land.corners(leg, shut).slice(1));
      }
      return out;
    };
    const V = ROW.via, corner = must(xz(V.corner), "outside the fort's south-west tower"), gateNE = must(round(ROW.north, 40), 'inside the ring in the north-east');
    const deck = level.solids.find((s) => s.tag === 'bridge' && V.deck[0] > s.box.min.x && V.deck[0] < s.box.max.x && V.deck[1] > s.box.min.z && V.deck[1] < s.box.max.z)!;
    // (the lane and nothing else leads in: until its start the ring is shut to the search, so it finds no shorter way over the open side)
    const outside: Shut = (x, z) => inFort(x, z) || ringD(x, z) < C.ring.r + 1.5;
    /** the last metres before the first step onto the ring, and that step */
    const end = (line: readonly Vec3[]): Vec3[] => {
      const k = line.findIndex(on);
      expect(k, 'the way leads onto the ring').toBeGreaterThan(0);
      let from = k, d = 0;
      while (from > 0 && d < ROW.last) d += flat(line[from], line[--from]);
      expect(d, 'the way is long enough').toBeGreaterThanOrEqual(ROW.last - 1);
      return line.slice(from);
    };
    const show = (l: readonly Vec3[]) => l.map((p) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`).join(' ');
    attempt('the way from the Fort shrine', () => {
      const start = must(xz(S.shrines.fort), 'behind the toll gate'), river = must(xz(V.river), 'by the river');
      const over = way([start, must(xz(V.deck), 'on the bridge', deck.box.max.y + 0.1), river], outside), first = over ?? way([start, river], outside);
      overBridge = !!over;
      // (through the moat's water, as a player goes: on the narrow ledge south of it he has to jump at x 8, and this one never jumps)
      const lane = C.lane.line.map((p, i) => must(xz(p), `the lane's point ${i + 1}`, undefined, (x, z) => laneD(x, z) > C.lane.half));
      const mouthOfLane = lane[lane.length - 1], inward = yawTo(mouthOfLane, RING);
      const last = must({ x: mouthOfLane.x + Math.sin(inward) * 2, z: mouthOfLane.z + Math.cos(inward) * 2 }, 'inside the ring by the lane');
      const along = way([river, corner, lane[0]], (x, z) => outside(x, z) || (z < -168.4 && x > -32 && x < 16)), inBy = way([...lane, last], inFort);
      if (!first || !along || !inBy) throw new Error('campfire way: there is no way on foot from the Fort shrine to the ring outside the fort');
      corners = [...first, ...along.slice(1), ...inBy.slice(1)];
      fromShrine = paces(corners);
      byLane = end(fromShrine);
      console.log(`campfire way the route of row 1, ${long(corners).toFixed(0)} m, ${over ? 'over the bridge' : 'NOT OVER THE BRIDGE: from its deck no way leads on outside the fort'}: `
        + show(corners));
    });
    attempt('the way in from the north-east', () => {
      const north = way([corner, gateNE], (x, z) => inFort(x, z) || laneD(x, z) < 2 || (ringD(x, z) < C.ring.r + 1.5 && flat({ x, z }, gateNE) > 4));
      if (!north) throw new Error('campfire way: there is no way on foot round to the north-east side of the ring');
      byNorth = end(paces(north));
    });
    // (open ground, dry, clear of the growth, and he can step straight in from it)
    mouth = [];
    for (let a = -10; a <= 80; a += 2.5) {
      const p = round(C.ring.r + 1.9, a), q = land.near(p, land.ph.terrainHeight(p.x, p.z) + 1, (x, z) => on({ x, z }));
      if (q && flat(p, q) < 0.8 && !land.growth(q) && !land.depth(q) && land.path(q, gateNE, (x, z) => inFort(x, z) || flat({ x, z }, gateNE) > 14)) mouth.push(q);
    }
    console.log(`campfire way the last ${ROW.last} m from the north-east start at ${byNorth.length ? where(byNorth[0]) : '-'}; the open side of the ring: ${mouth.map(where).join(' ') || '-'}`);
  }, 1_800_000);

  // ---------------------------------------------------------------- one page of the game
  interface Noted { id: number; level: Awareness; why: string; at: Vec3 }
  interface Tell { id: number; kind: string; t: number; /** he was on the ring as it began */ onIt: boolean }
  /** `edge` false: the same level without battles, so without the ring's edge. `posts`: who stands somewhere else than on the map. */
  const page = (start: Vec3, yaw: number, o: { edge?: boolean; posts?: Readonly<Record<number, P2>> } = {}) => {
    const enemies = structuredClone(everybody);
    for (const e of enemies) {
      const p = o.posts?.[e.id];
      if (!p) continue;
      Object.assign(e, { pos: floor(xz(p)), yaw: yawTo(xz(p), RING) });
      delete e.patrol;
    }
    const L: Level = { ...level, ...(o.edge === false ? { battles: undefined } : {}), spawns: { ...level.spawns, player: { ...start, y: start.y + 0.02 }, playerYaw: yaw, enemies } };
    const sim = new Sim(L, { activation: true }), log: BenchEvent[] = [], why = new Map<number, string>();
    sim.events.onAny((type, p) => void log.push({ type, p: p as unknown as Record<string, unknown>, time: sim.time }));
    const battles = new HeartBattles(L, null, { sim, spawn: (s) => components.spawnSome(sim, L, s) });
    const player = components.createPlayer(sim, L) as unknown as Player;
    components.setShurikenMax(ROW.shurikens, false);
    components.spawnEnemies(sim, L);
    prepareNav(sim.physics);
    expect([player.hp(), player.hud().shuriken], 'his hearts and his shurikens').toEqual([ROW.hearts, ROW.shurikens]);
    const eye = new GameEye(sim.physics, player, yaw);
    let last: InputState = inp({ yaw }), steps = 0;
    const f = {
      sim, log, battles, player, eye, yaw,
      /** he is given his health back before every step: a row about places does not end with his death */
      whole: false,
      king: false,
      noted: new Map<number, Noted>(),
      /** who could have noticed him: near enough for a sprint, or with a clear line as far as anybody who does not know of him sees */
      could: new Set<number>(),
      tells: [] as Tell[],
      /** what he lost, and what he took from the three */
      lost: 0, dealt: 0, struckAt: -Infinity,
      ctx: (): SimContext => sim.context(last, FIXED_DT),
      /** by his number: after a reset another actor has it */
      foe: (id: number): EnemyActor => sim.actors.filter((a) => a.id === id).pop() as EnemyActor,
      living: (ids: readonly number[]): EnemyActor[] => ids.map((id) => f.foe(id)).filter((a) => a && a.hp() > 0),
      state: () => battles.list().find((b) => b.groupId === F.group)?.state,
      step(input: InputState | null): void {
        if (f.whole) player.health.hp = player.health.max = 99;
        const i = eye.see(input);
        i.fovY = (eye.cam.fov * Math.PI) / 180;
        i.aspect = 16 / 9;
        last = i;
        f.yaw = i.cameraYaw;
        sim.step(i, FIXED_DT);
        battles.step(sim.context(i, FIXED_DT));
        const looks = steps++ % 15 === 0;
        for (const a of sim.actors) {
          if (a.faction !== 'enemy' || !a.alive()) continue;
          const how = a.awareness();
          if (how !== 'unaware' && !f.noted.has(a.id)) f.noted.set(a.id, { id: a.id, level: how, why: why.get(a.id) ?? 'no reason given', at: { ...player.pos } });
          if (!looks || f.could.has(a.id)) continue;
          const d = flat(a.pos, player.pos);
          if (d <= STEALTH.noiseSprint || (d <= ARCHER.watchRange && sim.physics.lineOfSight(up(a.pos, EYE), boxCenter(player.bounds())))) f.could.add(a.id);
        }
      },
      /** Turned to `to`, as the bench's players turn */
      look: (to: Vec3): InputState => {
        const c = chestOf(player), i = inp({ yaw: yawTo(player.pos, to) });
        i.cameraPitch = Math.atan2(to.y - c.y, Math.max(0.01, flat(c, to)));
        return i;
      },
      /** `secs` of it; true: `each` said that it is over */
      run(secs: number, each: () => InputState | null | true): boolean {
        for (let k = 0; k < Math.round(secs / FIXED_DT) && player.alive(); k++) {
          const i = each();
          if (i === true) return true;
          f.step(i);
        }
        return false;
      },
      pace(gait: Gait | 'walk', to: XZ): InputState {
        const y = yawTo(player.pos, to);
        if (gait === 'walk') return inp({ move: { x: 0, y: 0.45 }, yaw: y }); // (the stick half way)
        return gait === 'run' ? inp({ down: ['forward'], yaw: y }) : inp({ down: ['forward', gait], held: { [gait]: 1 }, yaw: y });
      },
      /** Stood still, and still updated by nobody: he neither wakes nor strikes, and his battle stays unwon */
      still: (ids: readonly number[]): void => { for (const id of ids) Object.assign(f.foe(id), { update: () => undefined }); },
      rouse: (ids: readonly number[]): void => { for (const id of ids) f.foe(id).notice(f.ctx(), { ...player.pos }, 'group'); },
    };
    const begins = (id: number, kind: string) => void f.tells.push({ id, kind, t: sim.time, onIt: on(player.pos) });
    sim.events.on('awareness', (e) => void why.set(e.enemyId, e.reason ?? 'no reason given'));
    sim.events.on('bossEngaged', (e) => { if (e.enemyId === KING) f.king = true; });
    sim.events.on('enemyTelegraph', (e) => { if (e.duration > 0) begins(e.enemyId, e.kind); }); // (0: one is called off)
    sim.events.on('groundTell', (e) => { if (e.ownerId !== player.id) begins(e.ownerId, e.kind); });
    sim.events.on('throw', (e) => { if (e.ownerId !== player.id) begins(e.ownerId, 'throw'); });
    sim.events.on('hit', (e) => {
      if (e.targetId === player.id && e.damage > 0) (f.lost += e.damage), (f.struckAt = sim.time);
      if (e.attackerId === player.id && THREE.includes(e.targetId)) f.dealt += e.damage;
    });
    return f;
  };
  type Page = ReturnType<typeof page>;
  const health = (a: EnemyActor) => (a as unknown as { health: Health }).health;

  // ---------------------------------------------------------------- 1 and 2: his walks
  interface Walk { arrived: boolean; king: boolean; noted: Noted[]; could: number; secs: number; at: Vec3 }
  /** Along the line in this gait until he stands on the ring. He waits sneaking first: the watchman is at another place of his round each time. */
  const walk = (line: readonly Vec3[], gait: Gait, seed: number): Walk => {
    const rng = new Rng(seed), p0 = { x: line[0].x + rng.range(-0.3, 0.3), y: line[0].y + 0.05, z: line[0].z + rng.range(-0.3, 0.3) }, f = page(p0, yawTo(line[0], line[1]));
    f.run(rng.range(0, ROW.round), () => inp({ down: ['sneak'], held: { sneak: 1 }, yaw: f.yaw }));
    const t0 = f.sim.time;
    let k = 1;
    const arrived = f.run(ROW.walk[gait], () => {
      if (on(f.player.pos)) return true;
      for (let j = k; j <= Math.min(line.length - 2, k + 3); j++) if (flat(line[j], f.player.pos) < ROW.lead[gait]) k = j + 1;
      return f.pace(gait, line[k]);
    });
    // (the three are no part of the question: they are to see him come)
    const others = (id: number) => !THREE.includes(id);
    return { arrived, king: f.king, noted: [...f.noted.values()].filter((q) => others(q.id)), could: [...f.could].filter(others).length, secs: f.sim.time - t0, at: { ...f.player.pos } };
  };
  const told = (q: Noted) => `${q.id}${q.id === KING ? ' THE KING' : ''} ${q.level} by ${q.why}, him at ${where(q.at)}`;
  const runText = (gait: Gait, n: number, r: Walk) => `${gait}, run ${n + 1}: ${r.arrived ? `there after ${s1(r.secs)} s` : `NOT THERE, at ${where(r.at)}`}`
    + `${r.king ? ", THE KING'S FIGHT HAS STARTED" : ''}; ${r.noted.map(told).join('; ') || 'nobody'}`;
  const woken = (runs: readonly Walk[]): string => {
    const by = new Map<number, Noted[]>();
    for (const q of runs.flatMap((r) => r.noted)) by.set(q.id, [...(by.get(q.id) ?? []), q]);
    return [...by].map(([id, l]) => `${id}${id === KING ? ' THE KING' : ''} in ${l.length}, first with him at ${where(l[0].at)}`).join(', ') || 'nobody';
  };
  const gaitText = (gait: Gait, runs: readonly Walk[]) =>
    `${gait}: there ${runs.filter((r) => r.arrived).length}/${RUNS}, ${s1(med(runs.map((r) => r.secs)))} s, `
    + `the King's fight in ${runs.filter((r) => r.king).length}, noticed in ${runs.filter((r) => r.noted.length).length}, wakes ${woken(runs)}`;
  /** Could anything have gone wrong for the one who sneaks? */
  const shows = (all: readonly (readonly Walk[])[]) => all.some((runs) => runs.some((r) => r.noted.length || r.could));

  it('1: from the Fort shrine round the fort', T, () => {
    need(fromShrine, 'the way from the Fort shrine');
    const all = GAITS.map((g) => times((n) => walk(fromShrine, g, 6101 + n)));
    // (the watchmen are the King's too: `kings`)
    const good = (r: Walk) => r.arrived && !r.king && !r.noted.some((q) => kings.has(q.id)), bad = all[0].flatMap((r, n) => (good(r) ? [] : [runText('sneak', n, r)]));
    tell('1 from the Fort shrine', [`${long(fromShrine).toFixed(0)} m${overBridge ? '' : ', NOT OVER THE BRIDGE'}`,
      `unnoticed by the King's and there, sneaking ${RUNS - bad.length} of ${RUNS}`, ...GAITS.map((g, i) => gaitText(g, all[i])),
      `had a chance to notice him sneaking: ${med(all[0].map((r) => r.could))} of them (median)${shows(all) ? '' : ': THIS ROW SHOWS NOTHING'}`], bad);
    expect.soft(corners.filter((p) => inFort(p.x, p.z)), 'the route keeps out of the fort').toEqual([]);
    expect.soft(overBridge, 'the route leads over the bridge').toBe(true);
    expect.soft(shows(all), 'this row shows nothing: nobody ever had a chance to notice him').toBe(true);
    expect.soft(bad.length, 'sneaking runs in which he is noticed, or does not arrive').toBe(0);
  });

  it('2: the last 30 m, by the lane and from the north-east', T, () => {
    for (const [name, line] of [['by the lane', byLane], ['from the north-east', byNorth]] as const) {
      expect.soft(line.length, `${name}: this row shows nothing: the way was not found (see the first lines)`).toBeGreaterThan(1);
      if (line.length < 2) continue;
      const all = GAITS.map((g) => times((n) => walk(line, g, 6201 + n))), judged = line === byLane;
      const bad = judged ? all[0].flatMap((r, n) => (r.arrived && !r.noted.length ? [] : [runText('sneak', n, r)])) : [];
      tell(`2 ${name}`, [`${long(line).toFixed(0)} m from ${where(line[0])}`, ...GAITS.map((g, i) => gaitText(g, all[i])),
        `had a chance to notice him sneaking: ${med(all[0].map((r) => r.could))} (median)${shows(all) ? '' : ': THIS ROW SHOWS NOTHING'}`], bad);
      // (by the lane nobody ever has a chance to notice him, so there it cannot be asked: the Mechanics Lead 8ea33c95)
      if (name !== 'by the lane') expect.soft(shows(all), `${name}: this row shows nothing: nobody ever had a chance to notice him`).toBe(true);
      expect.soft(all.flat().some((r) => r.arrived), `${name}: this row shows nothing: he never gets there`).toBe(true);
      expect.soft(bad.length, `${name}: sneaking runs in which he is noticed, or does not arrive`).toBe(0);
    }
  });

  // ---------------------------------------------------------------- 3
  const atTheStair = ROW.stair, inside = (k: number): XZ => { const m = mouth[k % mouth.length], y = yawTo(m, RING); return { x: m.x + Math.sin(y) * 5, z: m.z + Math.cos(y) * 5 }; };

  it('3a: he stands and walks on the ring, the three asleep: the watchmen never know of him; the three down, a won battle has no edge, and from the stair they do', T, () => {
    need(mouth, 'open ground beside the ring');
    type How = 'asleep' | 'down';
    /** s until a watchman is aware of him; null: none ever is */
    const stands = (how: How, posts: Readonly<Record<number, P2>> | undefined, edge: boolean, seed: number) => {
      const rng = new Rng(seed), f = page(floor(inside(seed)), rng.range(-3, 3), { edge, posts });
      f.whole = true;
      f.step(null); // (the battle has to have seen all three alive, or nobody can have fallen in it)
      if (how === 'down') for (const a of f.living(THREE)) health(a).damage(9999);
      else f.still(THREE);
      f.step(null);
      let goal: XZ = f.player.pos, next = 0, rest = 0, off = 0;
      f.run(ROW.stands, () => {
        const t = f.sim.time;
        if (!on(f.player.pos)) off += FIXED_DT;
        if (rest <= t && (t >= next || flat(goal, f.player.pos) < 0.5)) {
          rest = t + rng.range(1, 3);
          next = rest + 4;
          // (every other place is by the open side, where they are nearest)
          goal = rng.chance(0.5) ? round(rng.range(8, 11), rng.range(0, 70)) : round(rng.range(3, 11), rng.range(0, 360));
        }
        return t < rest ? inp({ yaw: f.yaw }) : f.pace('walk', goal);
      });
      const who = WATCH.flatMap((id) => { const q = f.noted.get(id); return q ? [told(q)] : []; });
      return { who, off, state: f.state() };
    };
    const lines: string[] = [], bad: string[] = [], faults: string[] = [];
    let seen = 0;
    for (const [place, posts] of [['at their posts', undefined], ['at the stair', atTheStair]] as const) {
      const bare = times((n) => stands('asleep', posts, false, 6301 + n)).filter((r) => r.who.length).length;
      seen += bare;
      for (const how of ['asleep', 'down'] as const) {
        const runs = times((n) => stands(how, posts, true, 6301 + n)), want = how === 'down' ? 'won' : 'waiting';
        runs.forEach((r, n) => {
          if (how !== 'down' && r.who.length) bad.push(`${place}, the three ${how} (the battle is ${r.state}), run ${n + 1}: ${r.who.join('; ')}`);
          // (turned round by the Mechanics Lead, 8ea33c95: the battle won, its edge is gone; from their posts they are too far off either way)
          if (how === 'down' && place === 'at the stair' && !r.who.length) bad.push(`${place}, the three ${how}, run ${n + 1}: nobody is aware of him`);
          if (r.state !== want) faults.push(`${place}, ${how}, run ${n + 1}: the battle is ${r.state}, not ${want}`);
          if (how !== 'down' && r.off > 0.5) faults.push(`${place}, ${how}, run ${n + 1}: he was off the ring for ${s1(r.off)} s`);
        });
        lines.push(`${place}, the three ${how}: unaware in ${runs.filter((r) => !r.who.length).length} of ${RUNS}`);
      }
      lines.push(`${place} WITHOUT THE EDGE they are aware of him in ${bare} of ${RUNS}${bare ? '' : ': FROM THERE NOTHING COULD HAPPEN'}`);
    }
    const off = WATCH.map((id) => `${id} ${s1(least([post(id).pos, ...(post(id).patrol ?? [])].map((p) => flat(p, RING))) - C.ring.r)} m`).join(', ');
    tell('3a on the ring', [`${ROW.stands} s each`, `from their posts to the ring's edge: ${off}`, ...lines, `faults ${faults.slice(0, 3).join('; ') || 'none'}`], bad);
    expect.soft(seen, 'this row shows nothing: without the edge they do not notice him either').toBeGreaterThan(0);
    expect.soft(faults, 'the runs are what they say').toEqual([]);
    expect.soft(bad.length, 'runs in which a watchman is aware of him, or with the three down is not').toBe(0);
  });

  // ---------------------------------------------------------------- the ordinary player
  /** ORDINARY, as denLive.test.ts has him: he answers one warning in two, somewhere from 0.4 s before the blow to its very moment. A white's strike out of
   *  its portal he answers as any other blow. Returns his decision for a step, `lag` frames late; `over` takes its place while he has to be elsewhere. */
  const ordinary = (f: Page, seed: number) => {
    const cut = beforeBlow(0.15, 'in'), aside = beforeBlow(0.15, 'left');
    const read: Notice = (k) => {
      const a = f.foe(k.id);
      if (!a) return null; // (his body has gone)
      const v = a.view();
      if (k.kind === 'portal' || !isBerserker(a) || v.telegraph === 'slash') return cut(k);
      if (v.telegraph !== 'rush' && v.anim !== 'rush') return aside(k);
      const d = Math.max(0, flat(k.enemy.pos, k.him.pos) - 0.9);
      return { at: Math.max(k.shownAt + 0.25, Math.max(k.t, k.shownAt + BERSERKER.rush.telegraph) + d / BERSERKER.rush.speed - 0.15 + (k.u * 2 - 1) * 0.04), way: 'left' };
    };
    const notice: Notice = (k) => { const n = read(k); return n && { ...n, at: Math.max(k.shownAt + 0.25, n.at + 0.15 - 0.4 * k.u) }; };
    const bot = fighterBot({
      eye: f.eye, seed, physics: f.sim.physics, notice, miss: 0.5,
      view: (id) => { const a = f.foe(id); return a && a.hp() > 0 ? a.view() : null; },
      windupWithin: (v) => (v.id === BERSERKER_ID ? 12 : 3.2),
      blowAt: ({ view: v, shownAt, duration, distance }) =>
        shownAt + duration + (v.id !== BERSERKER_ID ? 0 : v.telegraph === 'slam' ? BERSERKER.chop.flight : v.telegraph === 'rush' ? Math.max(0, distance - 0.9) / BERSERKER.rush.speed : 0),
    });
    const lag = seed % 4, queue: (InputState | null)[] = [];
    let read0 = f.log.length;
    return (ids: readonly number[], over: InputState | null = null): InputState | null => {
      const events = f.log.slice(read0);
      read0 = f.log.length;
      // (he fights whoever is after him; a white still waiting unseen is nobody yet)
      const act = bot.decide(senseFor(f.sim, f.player, f.living(ids).filter((a) => a.awareness() !== 'unaware'), events));
      queue.push(over && !act?.pressed.dodge ? over : act);
      return queue.length > lag ? queue.shift()! : null;
    };
  };
  /** Does the straight way between these two keep clear of the great trunk? */
  const clearOfTrunk = (a: XZ, b: XZ): boolean => {
    const d = { x: b.x - a.x, z: b.z - a.z }, t = Math.max(0, Math.min(1, ((RING.x - a.x) * d.x + (RING.z - a.z) * d.z) / (d.x * d.x + d.z * d.z || 1)));
    return Math.hypot(a.x + d.x * t - RING.x, a.z + d.z * t - RING.z) > C.great.r + 0.8;
  };
  /** Steered at the place, round the great trunk if that stands between */
  const around = (from: XZ, to: XZ): XZ => {
    if (clearOfTrunk(from, to)) return to;
    const out = yawTo(RING, from), side = Math.sin(yawTo(RING, to) - out) >= 0 ? 1 : -1, f = forwardFromYaw(out + side * 1.1);
    return { x: RING.x + f.x * 4, z: RING.z + f.z * 4 };
  };

  it('3b: he fights the watchmen outside the ring: nothing of the three begins at him', T, () => {
    need(mouth, 'open ground beside the ring');
    /** `awake`: he has begun the campfire's battle and stepped out again, so all three know of him */
    const fights = (awake: boolean, edge: boolean, seed: number) => {
      const spot = mouth[seed % mouth.length], f = page(awake ? floor(inside(seed)) : spot, yawTo(spot, RING), { edge }), decide = ordinary(f, seed);
      f.whole = true;
      f.step(null);
      let begun = true;
      if (awake) {
        f.rouse([BERSERKER_ID]);
        begun = f.run(5, () => (f.state() === 'fighting' || (!edge && f.sim.time > 1) ? true : f.look(chestOf(f.foe(BERSERKER_ID)))));
        f.run(10, () => (on(f.player.pos) ? f.pace('run', around(f.player.pos, spot)) : true));
        // (without the edge there is no battle to wake the other two)
        if (!edge) f.rouse(THREE);
      }
      f.rouse(WATCH);
      const from = f.sim.time;
      let on0 = 0;
      f.run(ROW.fights, () => {
        const slipped = on(f.player.pos);
        if (slipped) on0 += FIXED_DT;
        return decide(WATCH, slipped || flat(f.player.pos, spot) > 8 ? f.pace('run', around(f.player.pos, spot)) : null);
      });
      const since = f.tells.filter((q) => q.t >= from);
      return { begun, on0, theirs: since.filter((q) => THREE.includes(q.id) && !q.onIt), watch: since.filter((q) => WATCH.includes(q.id)).length };
    };
    const lines: string[] = [], bad: string[] = [], faults: string[] = [];
    let [without, struck] = [0, 0];
    for (const awake of [false, true]) {
      const name = awake ? 'the three awake' : 'the three asleep', runs = times((n) => fights(awake, true, 6401 + n));
      const bare = times((n) => fights(awake, false, 6401 + n)).filter((r) => r.theirs.length).length;
      without += bare;
      struck += sum(runs.map((r) => r.watch));
      runs.forEach((r, n) => {
        if (r.theirs.length) bad.push(`${name}, run ${n + 1}: ${r.theirs.slice(0, 4).map((q) => `${q.id} ${q.kind} at ${s1(q.t)} s`).join(', ')}`);
        if (!r.begun) faults.push(`${name}, run ${n + 1}: the campfire's battle never began`);
      });
      lines.push(`${name}: nothing of theirs in ${runs.filter((r) => !r.theirs.length).length} of ${RUNS}, the watchmen begin ${sum(runs.map((r) => r.watch))} attacks, `
        + `he slips onto the ring for ${s1(sum(runs.map((r) => r.on0)))} s in all`,
        `WITHOUT THE EDGE something of theirs in ${bare}`);
    }
    tell('3b outside the ring', [`${ROW.fights} s each`, ...lines, `faults ${faults.slice(0, 3).join('; ') || 'none'}`], bad);
    expect.soft(struck, 'this row shows nothing: the watchmen never attack').toBeGreaterThan(0);
    expect.soft(without, 'this row shows nothing: without the edge the three begin nothing either').toBeGreaterThan(0);
    expect.soft(faults, 'the runs are what they say').toEqual([]);
    expect.soft(bad.length, 'runs in which one of the three begins something at him').toBe(0);
  });

  // ---------------------------------------------------------------- 4
  // (restated by the Mechanics Lead, 24 December: by where he comes out, and "lost for good" is a fault. The watchman may not cross the campfire's ground, so after a crossing he goes round it)
  it('4a: he steps onto the ring and out of it again: the watchman who was on him is on him again, or on his way round', T, () => {
    need(mouth, 'open ground beside the ring');
    const south = mouth[0], north = mouth[mouth.length - 1], N = ROW.again, each = Math.ceil(RUNS / 2);
    expect(flat(south, north), 'this row shows nothing: m from where he steps on to where he steps off').toBeGreaterThan(3);
    const way = (from: Vec3, to: Vec3): number => { const l = land.path(from, to, (x, z) => on({ x, z })); return l ? long(l) : flat(from, to); };
    const walks: { name: string; ends: (n: number) => readonly [Vec3, Vec3]; within: number }[] = [
      { name: 'out where he went in', ends: (n) => (n % 2 ? [north, north] : [south, south]), within: N.within },
      { name: 'across, in at the south end and out at the north', ends: () => [south, north], within: N.round },
      { name: 'across, in at the north end and out at the south', ends: () => [north, south], within: N.round },
    ];
    const lines: string[] = [], bad: string[] = [];
    walks.forEach(({ name, ends, within }, w) => {
      const took: number[] = [], idles: { secs: number; at: Vec3 }[] = [];
      for (let n = 0; n < each; n++) {
        const rng = new Rng(6501 + 100 * w + n), [a, b] = ends(n), f = page(a, yawTo(a, post(WATCH[0]).pos));
        f.whole = true;
        f.step(null);
        f.still(THREE);
        f.rouse(WATCH);
        const nearest = () => f.living(WATCH).filter((q) => q.awareness() === 'alert').sort((p, q) => flat(p.pos, f.player.pos) - flat(q.pos, f.player.pos))[0];
        const there = f.run(25, () => { const q = nearest(); return q && flat(q.pos, f.player.pos) < N.near ? true : f.look(q ? chestOf(q) : post(WATCH[0]).pos); }), him = nearest();
        if (!there || !him) { bad.push(`${name}, run ${n + 1}: no watchman ever comes within ${N.near} m of him at ${where(a)}`); continue; }
        const deep = { x: a.x + (RING.x - a.x) * 0.3, z: a.z + (RING.z - a.z) * 0.3 }, until = rng.range(0.7, 3);
        let inFor = 0;
        f.run(10, () => {
          if (on(f.player.pos)) inFor += FIXED_DT;
          return inFor >= until ? true : flat(f.player.pos, deep) < 0.5 ? inp({ yaw: f.yaw }) : f.pace('run', deep);
        });
        const out = f.run(10, () => (on(f.player.pos) ? f.pace('run', b) : true)), t0 = f.sim.time;
        const has = () => { const k = (him as unknown as { debug(): BanditDebug }).debug(); return k.awareness === 'alert' && !!k.lastKnown && flat(k.lastKnown, f.player.pos) <= N.known; };
        // (idle: since he last began an attack or came 2 m nearer, along his own way round the ring, to where the player goes)
        let left = way(him.pos, b), since = t0, tick = 0, seen = f.tells.length, idle = { secs: 0, at: { ...him.pos } };
        const again = out && f.run(12, () => {
          if (has()) return true;
          if (f.tells.slice(seen).some((q) => q.id === him.id)) (since = f.sim.time), (seen = f.tells.length);
          if (tick++ % 15 === 0) { const d = way(him.pos, b); if (d <= left - 2) (left = d), (since = f.sim.time); }
          if (f.sim.time - since > idle.secs) idle = { secs: f.sim.time - since, at: { ...him.pos } };
          return flat(f.player.pos, b) < 0.5 ? inp({ yaw: f.yaw }) : f.pace('run', b);
        });
        const secs = again ? f.sim.time - t0 : Infinity;
        took.push(secs);
        idles.push(idle);
        const may = Math.hypot(idle.at.x - N.stands.at[0], idle.at.z - N.stands.at[1]) <= N.stands.at[2] ? N.stands.idle : N.idle;
        if (secs > within || idle.secs > may) bad.push(`${name}, run ${n + 1}: ${s1(inFor)} s on the ring, out at ${where(b)}: ${him.id} ${again ? `after ${s1(secs)} s` : `not in 12 s, he is ${him.awareness()} at ${where(him.pos)}`}, idle for ${s1(idle.secs)} s at ${where(idle.at)}`);
      }
      const worst = idles.reduce((p, q) => (q.secs > p.secs ? q : p), { secs: 0, at: south });
      lines.push(`${name}: on him again within ${within} s in ${took.filter((q) => q <= within).length} of ${each}, ${took.map((q) => (q === Infinity ? 'lost' : s1(q))).join(' ')} s; idle for ${s1(worst.secs)} s at the longest, at ${where(worst.at)}`);
      expect.soft(took.length, `this row shows nothing: ${name}: no watchman was ever on him`).toBeGreaterThan(0);
    });
    tell('4a out of the ring again', lines, bad);
    expect.soft(bad, 'runs over the bars').toEqual([]);
  });

  interface Rim {
    lost: number; dealt: number; lasting: number; won: boolean; secs: number; crossings: number; resets: number; attempts: number; opens: number;
    /** s from each step onto the ring to the next warning there */
    after: number[];
  }
  /** `hops`: he crosses the rim every 3 s; else he is the same player who stays and fights. Both are given their health back, so that both last. */
  const rim = (hops: boolean, seed: number): Rim => {
    const f = page(floor(inside(seed)), yawTo(inside(seed), RING)), decide = ordinary(f, seed);
    const out: Rim = { lost: 0, dealt: 0, lasting: 0, won: false, secs: 0, crossings: 0, resets: 0, attempts: 0, opens: 0, after: [] };
    const exits: readonly XZ[] = [mouth[0], mouth[mouth.length - 1], C.lane.line[2] ? xz(C.lane.line[2]) : mouth[0]];
    f.whole = true;
    // (a battle that starts over gets a new turn, so the listener is put on whichever there is before each step)
    let heard: SharedTurn | null = null;
    const listen = () => {
      const turn = squadFor(f.sim.physics, F.group).turn;
      if (!turn || turn === heard) return;
      const open = turn.open.bind(turn);
      turn.open = (...a) => { out.opens++; open(...a); };
      heard = turn;
    };
    const left = () => sum(f.living(THREE).map((a) => a.hp())), whole0 = left();
    let was = f.state(), onIt = on(f.player.pos), entered = NaN;
    const go = (i: InputState | null) => {
      listen();
      const tells = f.tells.length;
      f.step(i);
      const now = f.state(), here = on(f.player.pos);
      if (now === 'fighting' && was !== 'fighting') out.attempts++;
      if (now !== was) entered = NaN;
      if (here !== onIt) {
        out.crossings++;
        entered = here && now === 'fighting' ? f.sim.time : NaN;
      }
      if (!Number.isNaN(entered) && f.tells.slice(tells).some((q) => q.onIt && THREE.includes(q.id))) {
        out.after.push(f.sim.time - entered);
        entered = NaN;
      }
      [was, onIt] = [now, here];
    };
    go(null);
    f.rouse([BERSERKER_ID]);
    for (let k = 0; k < 5 / FIXED_DT && f.state() !== 'fighting'; k++) go(f.look(chestOf(f.foe(BERSERKER_ID))));
    const t0 = f.sim.time, [lost0, dealt0] = [f.lost, f.dealt];
    while (f.sim.time - t0 < ROW.hop.whole && f.state() !== 'won') {
      const p = f.player.pos, leaves = hops && Math.floor((f.sim.time - t0) / ROW.hop.every) % 2 === 1;
      // (out by whichever way is nearest; back in as far as the fight)
      const exit = exits.reduce((a, b) => (flat(b, p) < flat(a, p) ? b : a)), back = { x: p.x + (RING.x - p.x) * 0.4, z: p.z + (RING.z - p.z) * 0.4 };
      const over = leaves ? (flat(p, exit) < 0.6 ? inp({ yaw: yawTo(p, RING) }) : f.pace('run', around(p, exit))) : on(p) ? null : f.pace('run', back);
      go(decide(THREE, over));
    }
    return Object.assign(out, {
      lost: f.lost - lost0, dealt: f.dealt - dealt0, lasting: whole0 - left(), won: f.state() === 'won', secs: f.sim.time - t0,
      resets: f.log.filter((e) => e.type === 'battleReset').length,
    });
  };
  let hopped: Rim[] | null = null;
  const hoppers = () => (hopped ??= times((n) => rim(true, 6601 + n)));

  it('4b: the quiet of the opening comes once an attempt, not at every step onto the ring', T, () => {
    need(mouth, 'open ground beside the ring');
    const { quiet } = F.opening, runs = hoppers(), after = runs.flatMap((r) => r.after), soonest = least(after);
    const bad = runs.flatMap((r, n) => (r.opens === r.attempts ? [] : [`run ${n + 1}: ${r.opens} openings in ${r.attempts} attempts, ${r.crossings} crossings`]));
    tell('4b the quiet', [`${sum(runs.map((r) => r.opens))} openings in ${sum(runs.map((r) => r.attempts))} attempts of ${RUNS} runs, he crosses the rim ${sum(runs.map((r) => r.crossings))} times`,
      `after ${after.length} steps back onto the ring in the same attempt the next warning came after ${s1(soonest)} s at the soonest, `
        + `median ${s1(med(after))} s, under ${quiet} s in ${after.filter((q) => q < quiet).length}`,
      ...(after.length ? [] : ['THIS ROW SHOWS NOTHING'])], bad);
    expect.soft(sum(runs.map((r) => r.attempts)), 'this row shows nothing: the battle never begins').toBeGreaterThan(0);
    expect.soft(after.length, 'this row shows nothing: no warning ever follows a step back onto the ring').toBeGreaterThan(0);
    expect.soft(bad.length, 'runs with more or fewer openings than attempts').toBe(0);
    expect.soft(soonest, `every step onto the ring is followed by ${quiet} s of quiet, as if each opened the battle again`).toBeLessThan(quiet);
  });

  it('4c: who hops over the rim is not better off than who stays', T, () => {
    need(mouth, 'open ground beside the ring');
    const hop = hoppers(), stay = times((n) => rim(false, 6601 + n)), total = (l: readonly Rim[], k: 'lost' | 'dealt' | 'lasting' | 'crossings' | 'resets') => sum(l.map((r) => r[k]));
    const say = (name: string, l: readonly Rim[]) => `${name}: hearts lost ${total(l, 'lost')} in all, median ${med(l.map((r) => r.lost))}; `
      + `dealt ${total(l, 'dealt').toFixed(0)}, median ${med(l.map((r) => r.dealt)).toFixed(0)}, wounds left at the end ${total(l, 'lasting').toFixed(0)}; `
      + `won ${l.filter((r) => r.won).length}, ${s1(med(l.map((r) => r.secs)))} s; crossings ${total(l, 'crossings')}, started over ${total(l, 'resets')} times`;
    // (by wins and hearts, the Mechanics Lead 8ea33c95: what he deals is printed only, for who fights 60 s deals more than who wins in 13)
    const wins = (l: readonly Rim[]) => l.filter((r) => r.won).length, worse = { lost: total(hop, 'lost') >= total(stay, 'lost'), won: wins(hop) <= wins(stay) };
    const pairs = hop.flatMap((h, n) => (h.lost < stay[n].lost || (h.won && !stay[n].won)
      ? [`run ${n + 1}: hopping he loses ${h.lost} and deals ${h.dealt.toFixed(0)}, staying ${stay[n].lost} and ${stay[n].dealt.toFixed(0)}`] : []));
    tell('4c hopping', [`${ROW.hop.whole} s, over the rim every ${ROW.hop.every} s`, say('he hops', hop), say('he stays', stay),
      `better off hopping in hearts: ${worse.lost ? 'no' : 'YES'}, in wins: ${worse.won ? 'no' : 'YES'}`],
      worse.lost && worse.won ? [] : pairs);
    expect.soft(total(stay, 'lost') * total(stay, 'dealt'), 'this row shows nothing: who stays neither loses nor deals anything').toBeGreaterThan(0);
    expect.soft(med(hop.map((r) => r.crossings / Math.max(1, r.secs))), 'this row shows nothing: he hardly crosses the rim').toBeGreaterThan(0.5 / ROW.hop.every);
    expect.soft(worse, 'he is not better off in either').toEqual({ lost: true, won: true });
  });

  // ---------------------------------------------------------------- 5
  it('5: twenty fights with the watchmen beside the ring: how often do they end up on it (a figure)', T, () => {
    need(mouth, 'open ground beside the ring');
    type Way = 'a roll' | 'a shove' | 'his own steps';
    const fight = (seed: number) => {
      const spot = mouth[seed % mouth.length], f = page(spot, yawTo(spot, post(WATCH[0]).pos)), decide = ordinary(f, seed), spells: { by: Way; secs: number }[] = [];
      // (every hit that costs him something, whoever deals it, from the first step to the last; in the strip: where he is as it lands, and off the ring)
      const hits = { all: 0, side: 0 };
      f.sim.events.on('hit', (e) => {
        if (e.targetId !== f.player.id || e.damage <= 0) return;
        hits.all++;
        if (inSide(f.player.pos) && !on(f.player.pos)) hits.side++;
      });
      f.step(null);
      f.rouse(WATCH);
      f.run(25, () => { const w = f.living(WATCH).find((a) => flat(a.pos, f.player.pos) < 8); return w ? true : f.look(post(WATCH[0]).pos); });
      const t0 = f.sim.time;
      let was = on(f.player.pos), rolled = -Infinity;
      f.run(ROW.beside.most, () => {
        const here = on(f.player.pos), t = f.sim.time, { mode } = f.player.motor;
        if (mode === 'dodge' || mode === 'airDash') rolled = t;
        if (here && !was) spells.push({ by: t - rolled < 0.1 ? 'a roll' : mode === 'hurt' || t - f.struckAt < ROW.beside.shove ? 'a shove' : 'his own steps', secs: 0 });
        if (here && spells.length) spells[spells.length - 1].secs += FIXED_DT;
        was = here;
        if (!f.living(WATCH).length) return true;
        return decide([...WATCH, ...THREE]);
      });
      return {
        spells, hits, attacks: f.tells.filter((q) => WATCH.includes(q.id)).length, began: f.state() === 'fighting' || f.log.some((e) => e.type === 'battleReset'),
        won: !f.living(WATCH).length, died: !f.player.alive(), secs: f.sim.time - t0,
      };
    };
    const runs = times((n) => fight(6701 + n)), thrown = (r: (typeof runs)[number]) => r.spells.filter((q) => q.by !== 'his own steps');
    const secs = runs.flatMap(thrown).map((q) => q.secs), attacks = sum(runs.map((r) => r.attacks));
    const count = (by: Way) => `${by} in ${runs.filter((r) => r.spells.some((q) => q.by === by)).length}`;
    tell('5 beside the ring', [`${RUNS} fights, ${s1(med(runs.map((r) => r.secs)))} s (median), won ${runs.filter((r) => r.won).length}, died ${runs.filter((r) => r.died).length}, `
        + `${attacks} attacks of the watchmen${attacks ? '' : ': THIS ROW SHOWS NOTHING'}`,
      `on the ring by a roll or a shove in ${runs.filter((r) => thrown(r).length).length} of ${RUNS}, ${secs.length} times, ${s1(med(secs))} s (median), ${s1(most(secs))} s at the longest`,
      `${count('a roll')}, ${count('a shove')}, ${count('his own steps')}`,
      `he takes ${sum(runs.map((r) => r.hits.side))} hits in the strip north-east of the ring (x ${SIDE_AREA.x0} to ${SIDE_AREA.x1}, z ${SIDE_AREA.z0} to ${SIDE_AREA.z1}, off the ring), `
        + `${sum(runs.map((r) => r.hits.all))} in all`, `the campfire's battle begins in ${runs.filter((r) => r.began).length}`]);
    expect.soft(attacks, 'this row shows nothing: the watchmen never attack').toBeGreaterThan(0);
  });

  // ---------------------------------------------------------------- 6
  it('6: what they see of the ring, and he of their places', T, () => {
    const grid: Vec3[] = [], reach = Math.ceil(C.ring.r);
    for (let x = -reach; x <= reach; x++) for (let z = -reach; z <= reach; z++) {
      const q = floor({ x: RING.x + x, z: RING.z + z }, 0.5);
      if (Math.hypot(x, z) <= C.ring.r && land.ph.isFree(body(q, STEP))) grid.push(q);
    }
    // (his patrol metre by metre; and the places campWoods.ts keeps clear for them, where nobody is posted)
    const legs = (id: number): XZ[] => { const { pos, patrol } = post(id); return patrol?.length ? paces(patrol).map((p) => ({ x: p.x, z: p.z })) : [pos]; };
    const places: { name: string; at: XZ[] }[] = [...WATCH.map((id) => ({ name: `${id}`, at: legs(id) })), { name: "campWoods' watch", at: CAMP_WOODS.watch.map(xz) }];
    const edge = Array.from({ length: 19 }, (_, k) => floor(round(C.ring.r - 0.5, k * 5), 0.5)).filter((q) => land.ph.isFree(body(q, STEP)));
    const sees = (a: Vec3, b: Vec3) => land.ph.lineOfSight(up(a, EYE), up(b, CHEST)), share = (n: number, of: number) => `${((100 * n) / Math.max(1, of)).toFixed(0)} %`;
    const parts = places.map(({ name, at }) => {
      const each = at.map((p) => {
        const q = floor(p), seen = grid.filter((g) => sees(q, g));
        return { q, seen: seen.length, near: seen.filter((g) => flat(g, q) <= NINJA.visionRange).length, alarmed: seen.filter((g) => flat(g, q) <= NINJA.visionRangeAlert).length };
      });
      const text = each.map((e) => `${where(e.q)} ${share(e.seen, grid.length)}, `
        + `within ${NINJA.visionRange} m ${share(e.near, grid.length)}, within ${NINJA.visionRangeAlert} m ${share(e.alarmed, grid.length)}`);
      const back = edge.map((p) => each.filter((e) => sees(p, e.q)).length), some = each.filter((e) => edge.some((p) => sees(p, e.q))).length;
      return `${name}, of the ring from each of ${each.length} places: ${text.join('; ')}; `
        + `from the north-east edge he sees ${some} of these places, from one spot at most ${most(back)}, on average ${s1(sum(back) / Math.max(1, back.length))}`;
    });
    tell('6 what they see', [`${grid.length} places of the ring, ${edge.length} on its north-east edge, whichever way they look`, ...parts]);
    expect.soft(grid.length, 'this row shows nothing: no ring').toBeGreaterThan(300);
    expect.soft(edge.length, 'this row shows nothing: no edge').toBeGreaterThan(5);
    expect.soft(places.every((p) => p.at.length > 0), 'this row shows nothing: a watchman has no place').toBe(true);
  });

  // ---------------------------------------------------------------- 7
  it('7: a trunk is not cover: he stands still behind a cherry of the strip, and the watchman is on him again', T, () => {
    need(mouth, 'open ground beside the ring');
    interface Trunk { x: number; z: number; r: number }
    // (from the built level, wherever they stand)
    const trunks: Trunk[] = level.solids.filter((s) => s.tag === 'trunk').map(({ box }) => {
      const c = boxCenter(box);
      return { x: c.x, z: c.z, r: Math.min(box.max.x - box.min.x, box.max.z - box.min.z) / 2 };
    }).filter(inSide);
    if (!trunks.length) tell('7 behind a trunk', ['no trunk in the strip: THIS ROW SHOWS NOTHING']);
    expect(trunks.length, 'this row shows nothing: no trunk in the strip north-east of the ring').toBeGreaterThan(0);

    const N = ROW.again, B = ROW.trunk, { ph } = land;
    /** A clear line from his eyes to the head, the middle or the shins of one who stands there: the three places perception.ts looks at */
    const clear = (w: Vec3, feet: Vec3) => [TALL - 0.15, TALL / 2, 0.35].some((h) => ph.lineOfSight(up(w, EYE), up(feet, h)));
    /** Where he stands behind this trunk, out of that watchman's sight: straight behind it, or as little beside that as keeps him off the ring (its edge
     *  would hide him, and that is row 4a) and clear of everything else. Null: there is no such place. */
    const behind = (t: Trunk, w: Vec3, y: number): Vec3 | null => {
      for (const off of [0, 0.15, -0.15, 0.3, -0.3, 0.45, -0.45, 0.6, -0.6, 0.75, -0.75, 0.9, -0.9]) {
        const d = forwardFromYaw(yawTo(w, t) + off), x = t.x + d.x * (t.r + R + B.gap), z = t.z + d.z * (t.r + R + B.gap);
        const q = { x, y: ph.groundHeight(x, z, y + STEP).y, z }, inward = forwardFromYaw(yawTo(q, RING));
        if (on(q) || on({ x: x + inward.x * 0.3, z: z + inward.z * 0.3 }) || !ph.isFree(body(q, STEP)) || clear(w, q)) continue;
        return q;
      }
      return null;
    };
    /** Steered at the place, round the trunk if that stands between */
    const past = (t: Trunk, from: XZ, to: XZ): XZ => {
      const d = { x: to.x - from.x, z: to.z - from.z }, k = Math.max(0, Math.min(1, ((t.x - from.x) * d.x + (t.z - from.z) * d.z) / (d.x * d.x + d.z * d.z || 1)));
      if (flat({ x: from.x + d.x * k, z: from.z + d.z * k }, t) > t.r + R) return to;
      const out = yawTo(t, from), side = Math.sin(yawTo(t, to) - out) >= 0 ? 1 : -1, f = forwardFromYaw(out + side * 1.1), r = t.r + R + 0.4;
      return { x: t.x + f.x * r, z: t.z + f.z * r };
    };

    const took: number[] = [], bad: string[] = [], never: string[] = [], used = new Set<Trunk>();
    let [hid, further] = [0, 0];
    for (let n = 0; n < RUNS; n++) {
      // (from one end of the open side to the other, and with the watchman nearer or farther as he goes)
      const rng = new Rng(6801 + n), a = mouth[Math.floor((n * mouth.length) / RUNS)], near = rng.range(B.from, N.near), f = page(a, yawTo(a, post(WATCH[0]).pos));
      f.whole = true;
      f.step(null);
      f.still(THREE);
      f.rouse(WATCH);
      const nearest = () => f.living(WATCH).filter((w) => w.awareness() === 'alert').sort((p, q) => flat(p.pos, f.player.pos) - flat(q.pos, f.player.pos))[0];
      const there = f.run(25, () => {
        const w = nearest();
        return w && flat(w.pos, f.player.pos) < near && clear(w.pos, f.player.pos) ? true : f.look(w ? chestOf(w) : post(WATCH[0]).pos);
      });
      const him = nearest();
      if (!there || !him) {
        never.push(`run ${n + 1}: no watchman ever sees him from within ${s1(near)} m at ${where(a)}`);
        continue;
      }
      // (the nearest trunk with a place behind it; a thin stem hides nobody, and behind some there is only the ring)
      const byWay = [...trunks].sort((p, q) => flat(p, f.player.pos) - flat(q, f.player.pos)), tree = byWay.find((t) => behind(t, him.pos, f.player.pos.y));
      const first = tree && behind(tree, him.pos, f.player.pos.y);
      if (!tree || !first) {
        never.push(`run ${n + 1}: behind no trunk of the strip is there a place out of the sight of ${him.id} at ${where(him.pos)}`);
        continue;
      }
      used.add(tree);
      if (tree !== byWay[0]) further++;
      // (the watchman comes on meanwhile, so the place behind the trunk moves; once he stands in it unseen he stays)
      let spot: Vec3 = first;
      const covered = f.run(B.reach, () => {
        spot = behind(tree, him.pos, f.player.pos.y) ?? spot;
        return flat(f.player.pos, spot) < 0.35 && !clear(him.pos, f.player.pos) ? true : f.pace('run', past(tree, f.player.pos, spot));
      });
      // (never hidden but at the trunk: the watchman kept him in sight all the way, which counts; never at the trunk at all: the run shows nothing)
      if (!covered && flat(f.player.pos, tree) > tree.r + R + 1) {
        never.push(`run ${n + 1}: he does not get to the trunk at ${where(tree)} in ${B.reach} s, he is at ${where(f.player.pos)}`);
        continue;
      }
      if (covered) hid++;
      const t0 = f.sim.time, stood = { ...f.player.pos };
      // (believing him about there is not enough, as he has only gone a few steps: the watchman must have him in sight and be near)
      const has = () => {
        const k = (him as unknown as { debug(): BanditDebug }).debug();
        return k.awareness === 'alert' && !!k.lastKnown && flat(k.lastKnown, f.player.pos) <= N.known && flat(him.pos, f.player.pos) <= N.near && clear(him.pos, f.player.pos);
      };
      const again = f.run(B.watched, () => (has() ? true : inp({ yaw: f.yaw }))), secs = again ? f.sim.time - t0 : Infinity;
      took.push(secs);
      if (secs > B.within) bad.push(`run ${n + 1}: behind the trunk at ${where(tree)}, he at ${where(stood)}${covered ? '' : ' (NEVER OUT OF SIGHT)'}${land.growth(stood) > 0 ? ' in dense growth' : ''}: `
        + `${him.id} ${again ? `after ${s1(secs)} s` : `not in ${B.watched} s, he is ${him.awareness()} at ${where(him.pos)}`}`);
    }
    tell('7 behind a trunk', [`${trunks.length} trunks in the strip, ${used.size} of them used, not the very nearest in ${further}`,
      `on him again within ${B.within} s in ${took.filter((q) => q <= B.within).length} of ${RUNS}`, `median ${s1(med(took))} s, worst ${s1(most(took))} s`,
      `the trunk took him out of sight in ${hid}${hid ? '' : ': THIS ROW SHOWS NOTHING'}`, `never got as far in ${never.length}`], [...bad, ...never]);
    expect.soft(hid, 'this row shows nothing: no trunk ever took him out of the watchman\'s sight').toBeGreaterThan(0);
    expect.soft(bad.length + never.length, `runs in which he is not on him again within ${B.within} s`).toBe(0);
  });

  // 8: THE GREAT CHERRY IS NO REST (the Mechanics Lead 1830e725). The fight has begun, and he puts the trunk between himself and the nearest of the three. Judged only while he is on the ring:
  // off it the battle tells nobody anything (the edge's rule), and a player who stands there and takes the blows is sometimes pushed off. That time is printed apart.
  // Two controls, from the moment he is behind the trunk. CHERRY_CONTROL=still holds the three still: both rows fail on every bar about striking and moving. CHERRY_CONTROL=blind takes every
  // line of sight away: standing, they must all lose him once their memory runs out (1830e725, ccef2f7f). With a battle that keeps its members told, that one needs the rule off as well.
  describe('8: behind the great cherry, the three after him', () => {
    const C = ROW.cherry;
    interface Rest { on: number; off: number; dark: number; darkOff: number; idle: number; still: number; one: number; who: string; blow: number; lost: number }
    const rests = (circles: boolean): { all: Rest[]; none: number } => {
      const T0 = level.solids.filter((s) => s.tag === 'trunk').map(({ box }) => { const c = boxCenter(box); return { x: c.x, z: c.z, r: Math.min(box.max.x - box.min.x, box.max.z - box.min.z) / 2 }; })
        .filter((q) => on(q)).sort((p, q) => q.r - p.r)[0];
      expect(T0, 'this row shows nothing: no trunk on the ring').toBeTruthy();
      const ring = T0.r + R;
      const shade = (w: XZ): XZ => { const d = forwardFromYaw(yawTo(w, T0)), r = ring + 0.25; return { x: T0.x + d.x * r, z: T0.z + d.z * r }; };
      /** Steered at the place, round the trunk if that stands between */
      const round = (from: XZ, to: XZ): XZ => {
        const d = { x: to.x - from.x, z: to.z - from.z }, k = Math.max(0, Math.min(1, ((T0.x - from.x) * d.x + (T0.z - from.z) * d.z) / (d.x * d.x + d.z * d.z || 1)));
        if (flat({ x: from.x + d.x * k, z: from.z + d.z * k }, T0) > ring) return to;
        const out = yawTo(T0, from), side = Math.sin(yawTo(T0, to) - out) >= 0 ? 1 : -1, f = forwardFromYaw(out + side * 0.9), r = ring + 0.4;
        return { x: T0.x + f.x * r, z: T0.z + f.z * r };
      };
      const wayTo = (w: XZ, to: XZ): number => { const mid = round(w, to); return mid === to ? flat(w, to) : flat(w, mid) + flat(mid, to); };
      const LANE = { x: -44.6, z: -146.4 }, ENTRY = { x: -45.2, z: -141 }; // (as the fight's own players come: campfireLive.test.ts)
      const all: Rest[] = [];
      let none = 0;
      for (let n = 0; n < RUNS; n++) {
        const rng = new Rng(7301 + n), a = floor({ x: LANE.x + rng.range(-0.4, 0.4), z: LANE.z + rng.range(-0.4, 0.4) }), f = page(a, yawTo(a, RING)), wake = rng.range(0.3, 1.5);
        f.whole = true;
        f.step(null);
        f.still(WATCH);
        const nearest = () => f.living(THREE).filter((w) => w.awareness() === 'alert').sort((p, q) => flat(p.pos, f.player.pos) - flat(q.pos, f.player.pos))[0];
        let fought = 0;
        const begun = f.run(30, () => {
          const w = nearest();
          if (w && f.state() === 'fighting') fought += FIXED_DT;
          if (fought > wake) return true;
          if (flat(f.player.pos, RING) > 6) return f.pace('run', flat(f.player.pos, ENTRY) > 1 && !on(f.player.pos) ? ENTRY : RING);
          return w ? f.look(chestOf(w)) : inp({ yaw: f.yaw });
        });
        if (!begun || !nearest()) { none++; continue; }
        const place = shade(nearest().pos);
        f.run(5, () => (flat(f.player.pos, place) < 0.4 ? true : f.pace('run', round(f.player.pos, place))));
        if (env.CHERRY_CONTROL === 'still') f.still(THREE);
        if (env.CHERRY_CONTROL === 'blind') Object.assign(f.sim.physics, { lineOfSight: () => false });
        const rest: Rest = { on: 0, off: 0, dark: 0, darkOff: 0, idle: 0, still: 0, one: 0, who: '', blow: 0, lost: 0 }, mark = new Map<number, { d: number; at: XZ }>(), own = new Map<number, number>(), lost0 = f.lost;
        let [k, tick, dark, gain, step, blow] = [f.tells.length, 0, 0, f.sim.time, f.sim.time, f.sim.time];
        f.run(C.secs, () => {
          const now = f.sim.time, up3 = f.living(THREE), foe = nearest() ?? up3[0];
          for (; k < f.tells.length; k++) if (THREE.includes(f.tells[k].id)) (gain = step = blow = now), own.set(f.tells[k].id, now);
          if (tick++ % 6 === 0) for (const w of up3) {
            const d = wayTo(w.pos, f.player.pos), m = mark.get(w.id);
            if (!m) { mark.set(w.id, { d, at: { x: w.pos.x, z: w.pos.z } }); continue; }
            if (d <= m.d - C.nearer) (m.d = d), (gain = now);
            else if (d > m.d) m.d = d; // (if he gets away it counts anew from there)
            if (flat(w.pos, m.at) >= C.nearer) (m.at = { x: w.pos.x, z: w.pos.z }), (step = now), own.set(w.id, now);
          }
          if (on(f.player.pos)) {
            rest.on += FIXED_DT;
            dark = nearest() ? 0 : dark + FIXED_DT;
            rest.dark = Math.max(rest.dark, dark);
            rest.idle = Math.max(rest.idle, now - gain);
            rest.still = Math.max(rest.still, now - step);
            rest.blow = Math.max(rest.blow, now - blow);
            // (each by himself, from the step in which he is up: a white who has not risen yet waits at his post, unaware)
            for (const w of up3) {
              if (w.awareness() === 'unaware' || !own.has(w.id)) own.set(w.id, now);
              const v = now - (own.get(w.id) ?? now);
              if (v > rest.one) (rest.one = v), (rest.who = `${w.id} ${w.awareness()} at ${where(w.pos)}, he at ${where(f.player.pos)}`);
            }
          } else {
            rest.off += FIXED_DT;
            if (!nearest()) rest.darkOff += FIXED_DT;
            dark = 0;
            gain = step = blow = now; // (back on it, every clock begins anew)
            own.clear();
          }
          if (!circles || !foe) return inp({ yaw: f.yaw });
          const to = shade(foe.pos);
          return flat(f.player.pos, to) < 0.3 ? inp({ yaw: f.yaw }) : f.pace('run', round(f.player.pos, to));
        });
        rest.lost = f.lost - lost0;
        all.push(rest);
      }
      return { all, none };
    };
    const say = (name: string, { all, none }: { all: Rest[]; none: number }) => tell(name, [`${all.length} runs of ${C.secs} s, ${none} without a start`,
      `on the ring: all three lose him ${s1(most(all.map((q) => q.dark)))} s at the longest`,
      `no blow begun and nobody ${C.nearer} m nearer: worst ${s1(most(all.map((q) => q.idle)))} s`, `all of them stand still at once: worst ${s1(most(all.map((q) => q.still)))} s`,
      `one of them stands still, ${C.nearer} m and no blow: worst ${s1(most(all.map((q) => q.one)))} s, over ${C.still} s in ${all.filter((q) => q.one > C.still).length} (${[...all].sort((p, q) => q.one - p.one)[0]?.who ?? '-'})`,
      `no blow begun: worst ${s1(most(all.map((q) => q.blow)))} s`, `hearts lost ${sum(all.map((q) => q.lost))} in all`,
      `off the ring, not judged: in ${all.filter((q) => q.off > 0).length} runs, ${s1(most(all.map((q) => q.off)))} s at the longest, all three lose him there for ${s1(most(all.map((q) => q.darkOff)))} s`], []);
    const whole = ({ all, none }: { all: Rest[]; none: number }) => {
      expect.soft(none, 'runs in which the fight never began').toBe(0);
      expect.soft(Math.min(...all.map((q) => q.on)), 'this row shows nothing: s on the ring').toBeGreaterThan(C.secs / 2);
      expect.soft(all.filter((q) => q.dark > 0).length, 'runs in which all three lose him on the ring').toBe(0);
    };
    it('8a: he stands behind it: the three never all lose him, and somebody always strikes or comes nearer', T, () => {
      const r = rests(false);
      say('8a standing behind the great cherry', r);
      whole(r);
      expect.soft(most(r.all.map((q) => q.idle)), `s without a blow begun or anybody ${C.nearer} m nearer`).toBeLessThanOrEqual(C.idle);
    });
    it('8b: he circles it: none of the three stands about, and the blows go on', T, () => {
      const r = rests(true);
      say('8b circling the great cherry', r);
      whole(r);
      expect.soft(most(r.all.map((q) => q.one)), `s in which one of the three stands still: neither ${C.nearer} m nor a blow`).toBeLessThanOrEqual(C.still);
      expect.soft(most(r.all.map((q) => q.blow)), 's without a blow begun at him').toBeLessThanOrEqual(C.blow);
    });
  });
});
