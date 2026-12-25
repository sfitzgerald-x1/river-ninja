// THE NIGHTLY SEARCH OF THE WHOLE JOURNEY with the REAL player: one build of the finished level (seed 1), one player put down again for every run, fixed
// seeds and a fixed number of runs. He plays at random (sprint, jump, double jump, dash, kicks off a wall) or, in every third run, the best chains of moves
// we know (`CHAINS`: double jump, dash, kick and spin at their measured times, which random keys hardly ever find):
//   (a) from each boss's court and the road before his seal: the Empress, the Ronin and the Shogun with their gates and wards shut on him, the seals of the
//       first three from the arena's side, and the palace's first gate and the Shogun's doors from the courts before them;
//   (b) at both sides of the valley, all along the road, in every leg;
//   (c) in the Bandit King's camp: his court, the banks outside its walls, and the foot of the King's wall in the east, on both its sides.
// TWO THINGS ARE ASKED OF EVERY RUN:
//   1. NOBODY GETS OUT: not over the map's edge, not behind the spawn's gate, not up the first leg's hillsides, not past a gate, ward or seal that is shut;
//   2. NOBODY IS STUCK. The Lead's words (23 Dec): some 2 s in which he stays within 0.75 m of where they began and is off his feet for all of them (HANG),
//      or changes between on his feet and off them four times or more with one direction held (SHAKE). Swimming, climbing and hanging by his hands are not
//      "off his feet". Stuck is also whoever the game's own net had to free, and whom none of 16 tries takes 3 m away from where his run ended.
// THE CONTROLS show that both rules bite, on the same level with one thing broken: a seal taken away, a ward and gate left open, a gap cut through the valley's
// side, and a pit of three walls against a shut seal.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Fort, type InputState, type Level, type Solid } from '../../core/contract';
import { GateController } from '../../core/gates';
import { emptyInput } from '../../core/input';
import { box3, boxesOverlap, type Box3, Rng, type Vec3 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { RELIEF_OF } from '../ascent/build';
import { beyondSeal, chainOfLevel } from '../ascent/closure';
import { buildJourney } from '../ascent/journey';
import type { ReliefInfo } from '../relief';
import { CHAINS, chainStep, realPlayer, type RealPlayer } from '../realTries.testkit';

const T = 900_000;
const BODY = 0.35, TALL = 1.8;
/** ticks: 2 s, the Lead's window; one run; the longest he holds one direction after it; one try to get away */
const TWO_S = Math.round(2 / FIXED_DT), RUN = 360, HOLD = 150, TRY = 90;
/** m: "on the spot" (the Lead); away from it */
const SPOT = 0.75, AWAY = 3;
/** runs at each place */
const RUNS = { seal: 12, court: 10, approach: 8, camp: 8, control: 10, pit: 3 } as const;
/** m of valley (z) for each pair of runs at its sides */
const EVERY = 32;
/** the first leg's hillsides are asked up to here; north of it the sakura maze has its own ground */
const LEG1_TO = -215;

type XZ = { x: number; z: number };
type Rule = (p: RealPlayer) => string | null;
type Aim = (rng: Rng) => XZ;
interface Result { out: string | null; stuck: string | null; at: Vec3; returned: boolean }

const show = (q: Vec3) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`;
const mid = (b: Box3): Vec3 => ({ x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2, z: (b.min.z + b.max.z) / 2 });
const holds = (b: Box3, q: Vec3) => q.x >= b.min.x && q.x <= b.max.x && q.y >= b.min.y && q.y <= b.max.y && q.z >= b.min.z && q.z <= b.max.z;
const flat = (a: XZ, b: XZ) => Math.hypot(a.x - b.x, a.z - b.z);
const yawTo = (a: XZ, b: XZ) => Math.atan2(b.x - a.x, b.z - a.z);
/** a point `by` metres on from `to`, seen from `from` */
const past = (from: XZ, to: XZ, by: number): XZ => { const l = flat(from, to) || 1; return { x: to.x + ((to.x - from.x) / l) * by, z: to.z + ((to.z - from.z) / l) * by }; };
const near = (q: XZ, by: number): Aim => (rng) => ({ x: q.x + rng.range(-by, by), z: q.z + rng.range(-by, by) });

// ------------------------------------------------------------------------------------------------ the Lead's rule
interface Tick { q: Vec3; off: boolean }
/** the last 2 s of a track; null: neither (or not yet 2 s, or he has moved) */
function lastTwo(log: readonly Tick[]): 'HANG' | 'SHAKE' | null {
  const from = log.length - TWO_S;
  if (from < 0) return null;
  const o = log[from].q;
  let off = 0, changes = 0;
  for (let i = log.length - 1; i >= from; i--) {
    const { q } = log[i];
    if (Math.hypot(q.x - o.x, q.y - o.y, q.z - o.z) > SPOT) return null;
    if (log[i].off) off++;
    if (i > from && log[i].off !== log[i - 1].off) changes++;
  }
  return off === TWO_S ? 'HANG' : changes >= 4 ? 'SHAKE' : null;
}

// ------------------------------------------------------------------------------------------------ the player
/** One simulation of a level without enemies, every seal and every barred gate shut (a gate that shuts only behind him, the walled village's, stands open). */
function rig(level: Level) {
  const sim = new Sim({ ...level, spawns: { ...level.spawns, enemies: [] }, checkpoints: [] });
  const bars = (level.barredGates ?? []).filter((g) => !g.shutsBehind).flatMap((g) => g.bar).map((box, i): Solid => ({ id: 910_000 + i, box, material: 'wood', tag: 'gate', slideTop: true }));
  const gates = new GateController(sim, { extraSolids: () => bars });
  const { p } = realPlayer(sim), ph = sim.physics;
  /** since `put`: the game put him back ('unstuck', 'water', 'hazard') or he died */
  let back = '';
  sim.events.on('playerReturned', (e) => void (back ||= e.reason));
  sim.events.on('playerDied', () => void (back ||= 'died'));

  /** put down at a place, on the highest thing under him that is no higher than `from`; true if a fifth of a second later he really stands (or swims) there */
  const put = ({ x, z }: XZ, from: number): boolean => {
    let y = -Infinity;
    for (const [a, b] of [[0, 0], [BODY, BODY], [-BODY, BODY], [BODY, -BODY], [-BODY, -BODY]]) {
      const g = ph.groundHeight(x + a, z + b, from);
      if (g.solid?.slideTop) return false;
      y = Math.max(y, g.y);
    }
    const at = { x, y: y + 0.02, z };
    if (!ph.isFree(box3(x - BODY, at.y, z - BODY, x + BODY, at.y + TALL, z + BODY))) return false;
    p.respawn({ ...at }, sim.context(emptyInput(), FIXED_DT));
    Object.assign(p.pos, at); // (exactly there)
    Object.assign(p.vel, { x: 0, y: 0, z: 0 });
    back = '';
    for (let k = 0; k < 12; k++) sim.step(emptyInput(), FIXED_DT);
    return !back && (p.body.grounded || p.body.mode === 'swim') && Math.hypot(p.pos.x - x, p.pos.y - at.y, p.pos.z - z) <= 1.5;
  };
  /** the first of 80 places drawn from `at` where he can stand; null: none */
  const start = (rng: Rng, at: (rng: Rng) => Vec3, ok: (q: Vec3) => boolean = () => true): Vec3 | null => {
    for (let n = 0; n < 80; n++) {
      const q = at(rng);
      if (put(q, q.y) && ok(p.pos)) return { ...p.pos };
    }
    return null;
  };

  const attached = () => p.body.mode === 'ledgeHang' || p.body.mode === 'climb';
  const tick = (): Tick => ({ q: { ...p.pos }, off: !p.body.grounded && p.body.mode !== 'swim' && !attached() });
  const walk = (yaw: number, o: { jump?: boolean; hold?: boolean; dash?: boolean; letGo?: boolean; slow?: boolean } = {}): void => {
    const i: InputState = emptyInput();
    i.cameraYaw = yaw;
    i.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
    i.move = { x: 0, y: 1 };
    i.down.forward = true;
    if (!o.slow) (i.down.sprint = true), (i.held.sprint = 1);
    if (o.jump) i.pressed.jump = true;
    if (o.jump || o.hold) i.down.jump = true;
    if (o.dash) i.pressed.dodge = i.down.dodge = true;
    if (o.letGo) i.pressed.sneak = i.down.sneak = true;
    sim.step(i, FIXED_DT);
  };

  /** Random keys: at the aim, or along what he is running at; new every 0.2 to 0.5 s. */
  const random = (rng: Rng, aim: Aim): (() => void) => {
    let yaw = yawTo(p.pos, aim(rng)), slow = false, next = 0, jumpAt = rng.int(6, 48), k = -1;
    return () => {
      k++;
      if (k >= next) {
        next = k + rng.int(12, 30);
        yaw = yawTo(p.pos, aim(rng)) + (rng.chance(0.7) ? rng.range(-0.8, 0.8) : (rng.chance(0.5) ? 1 : -1) * rng.range(1.2, 1.8));
        slow = rng.chance(0.15);
      }
      const mode = p.body.mode, air = mode === 'air' || mode === 'airDash', face = attached() || mode === 'wallRun' || mode === 'wallSlide';
      let jump = false, dash = false;
      if (mode === 'ground' || mode === 'slide') {
        if (k >= jumpAt) (jump = true), (jumpAt = k + rng.int(18, 72));
      } else if (air) {
        jump = rng.chance(0.06);
        dash = !jump && rng.chance(0.04);
      } else if (face) jump = rng.chance(0.12);
      walk(yaw, { slow, jump, dash, hold: air && rng.chance(0.7) });
    };
  };
  /** One of the known chains after another, each aimed anew. */
  const chains = (rng: Rng, aim: Aim): (() => void) => {
    let k = 0, yaw = 0, c = CHAINS[0];
    return () => {
      if (k === 0) (c = rng.pick(CHAINS)), (yaw = yawTo(p.pos, aim(rng)) + rng.range(-0.5, 0.5));
      chainStep(sim, p, yaw, k, c);
      k = (k + 1) % 120;
    };
  };

  /** ONE RUN from where he stands: he plays, then holds one direction, then tries to get away. */
  const run = (rng: Rng, aim: Aim, rule: Rule, o: { chain?: boolean; ticks?: number } = {}): Result => {
    const from = show(p.pos), play = (o.chain ? chains : random)(rng, aim);
    let log: Tick[] = [], ended: Result | null = null;
    const end = (out: string | null, stuck: string | null): Result => ({ out: out && `from ${from}: ${out} at ${show(p.pos)}`, stuck: stuck && `from ${from}: ${stuck}`, at: { ...p.pos }, returned: !out && !stuck && !!back });
    /** after every tick; true: the run is over */
    const over = (shakes: boolean): boolean => {
      const last = log.length ? log[log.length - 1].q : p.pos;
      const out = back ? null : rule(p);
      log.push(tick());
      if (out) ended = end(out, null);
      else if (back === 'unstuck') ended = end(null, `the game had to free him at ${show(last)}`);
      else if (back) ended = end(null, null); // (a fall into water or a chasm that the game takes him out of, or a death: he plays on)
      else {
        const w = lastTwo(log);
        // (SHAKE only with one direction held and no key pressed: a man who jumps on the spot of his own will changes as often)
        if (w === 'HANG' || (w === 'SHAKE' && shakes)) ended = end(null, `${w} at ${show(p.pos)}, ${p.body.mode}`);
      }
      return !!ended;
    };
    for (let k = 0; k < (o.ticks ?? RUN); k++) { play(); if (over(false)) return ended!; }
    // HE HOLDS ONE DIRECTION
    log = [];
    const spot = { ...p.pos }, yaw = yawTo(p.pos, aim(rng));
    for (let k = 0; k < HOLD; k++) {
      walk(yaw);
      if (over(true)) return ended!;
      if (flat(p.pos, spot) >= AWAY) return end(null, null);
    }
    // HE TRIES TO GET AWAY: eight ways on foot, then eight with a jump and a double jump; he lets go of whatever he holds first
    for (let n = 0; n < 16; n++) {
      log = [];
      for (let k = 0; k < TRY; k++) {
        const jump = n >= 8 && (k === 12 || k === 30);
        walk(yaw + Math.PI + (n * Math.PI) / 4, { jump, hold: n >= 8 && k >= 12 && k < 60, letGo: k === 0 && attached() });
        if (over(n < 8)) return ended!;
        if (flat(p.pos, spot) >= AWAY) return end(null, null);
      }
    }
    return end(null, `no way takes him ${AWAY} m from ${show(spot)}, ${p.body.mode}`);
  };

  /** a fort's gate and wards shut on him, by the game's own controller */
  const shut = (f: Fort): boolean => {
    if (!start(new Rng(4000 + f.id), inCourt(f.courtyard))) return false;
    sim.events.emit('bossEngaged', { enemyId: f.bossSpawnId, fortId: f.id, name: f.name });
    for (let k = 0; k < 120 && !gates.isClosed(f.id); k++) { sim.step(emptyInput(), FIXED_DT); gates.step(); }
    return gates.isClosed(f.id);
  };
  return { sim, p, ph, put, start, run, shut };
}
type Rig = ReturnType<typeof rig>;
/** anywhere on a court's floor (its box begins half a metre under it) */
const inCourt = (c: Box3) => (rng: Rng): Vec3 => ({ x: rng.range(c.min.x + 0.6, c.max.x - 0.6), y: c.min.y + 1.5, z: rng.range(c.min.z + 0.6, c.max.z - 0.6) });

/** The runs of a row, added up. */
class Tally {
  runs = 0;
  returned = 0;
  readonly out: string[] = [];
  readonly stuck: string[] = [];
  readonly nowhere: string[] = [];
  add(what: string, r: Result | null): void {
    if (!r) return void this.nowhere.push(what);
    this.runs++;
    if (r.returned) this.returned++;
    if (r.out) this.out.push(`${what} ${r.out}`);
    if (r.stuck) this.stuck.push(`${what} ${r.stuck}`);
  }
  say(row: string): void {
    const list = (l: string[]) => `${l.length}${l.length ? `: ${l.slice(0, 6).join(' | ')}` : ''}`;
    console.log(`SEARCH ${row}: ${this.runs} runs, ${this.returned} put back or dead on the way; out ${list(this.out)}; stuck ${list(this.stuck)}; no start ${list(this.nowhere)}`);
  }
  /** nobody out, nobody stuck, and every run was really made */
  clean(row: string, runs: number): void {
    this.say(row);
    expect(this.out.slice(0, 8), `${row}: out`).toEqual([]);
    expect(this.stuck.slice(0, 8), `${row}: stuck`).toEqual([]);
    expect(this.nowhere, `${row}: no place to start from`).toEqual([]);
    expect(this.runs, `${row}: runs made`).toBe(runs);
  }
}

// ------------------------------------------------------------------------------------------------ the level
let J: Level, info: ReliefInfo, open: Rig, fight: Rig;
/** the road, every 2 m, by stretches of `EVERY` metres of valley */
let road: (Vec3 & { leg: number })[][];
/** nobody comes south of this line (z), behind the spawn's gate */
let spawnGate: number;
const fort = (id: number): Fort => {
  const f = J.forts.find((q) => q.id === id);
  if (!f) throw new Error(`no fort ${id}`);
  return f;
};
const barred = (id: number) => {
  const g = J.barredGates?.find((q) => q.id === id);
  if (!g) throw new Error(`no barred gate ${id}`);
  return g;
};

beforeAll(() => {
  J = buildJourney(1);
  info = RELIEF_OF.get(J)!;
  const catchZone = J.zones.find((z) => z.tag === 'behind the spawn gate');
  if (!catchZone) throw new Error('the zone behind the spawn gate is gone: where does the map end in the south?');
  spawnGate = catchZone.box.max.z + 0.6; // (its solids end 1 m before the zone)
  const by = new Map<number, (Vec3 & { leg: number })[]>();
  for (const { points, leg = 1 } of J.paths ?? [])
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i], n = Math.max(1, Math.ceil(flat(a, b) / 2));
      for (let k = 0; k < n; k++) {
        const q = { x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n, z: a.z + ((b.z - a.z) * k) / n, leg };
        const bin = Math.floor(q.z / EVERY), l = by.get(bin);
        if (l) l.push(q); else by.set(bin, [q]);
      }
    }
  road = [...by].sort(([a], [b]) => a - b).map(([, l]) => l);
  open = rig(J);
  fight = rig(J);
}, T);

// ------------------------------------------------------------------------------------------------ rule 1: out
/** OUT OF THE MAP: over the crest at its sides (10 m; from the palace's hill on 4 m: nothing proves more there), behind the spawn's gate, off its north
 *  end, under its ground; or on his feet on the first leg's hillside, 6 m and more over the road. */
const offMap = (ph: PhysicsWorld): Rule => (p) => {
  const q = p.pos, B = J.bounds, side = q.z < 750 ? 10 : 4;
  if (q.x < B.min.x + side || q.x > B.max.x - side || q.z > B.max.z - 4) return 'over the edge of the map';
  if (q.z < spawnGate) return "behind the spawn's gate";
  if (q.y < ph.terrainHeight(q.x, q.z) - 3) return 'under the ground';
  const tv = info.tight;
  if (tv && q.z > tv.gateZ + 2 && q.z < LEG1_TO && p.body.mode === 'ground' && !p.body.groundSolid && !tv.onFloor(q.x, q.z)) {
    let best = Infinity, y = Infinity;
    for (const l of road) for (const r of l) if (Math.abs(r.z - q.z) < best && r.leg === 1) (best = Math.abs(r.z - q.z)), (y = r.y);
    if (q.y > y + 6) return "up the first leg's hillside";
  }
  return null;
};
interface Seal { box: Box3; at: Vec3; up: 1 | -1; shelf: number }
/** the way onward from a fort: its seal, the side it leads to, and the arena's shelf of ground (all south of the stretch, where the relief's own record still holds) */
function sealOf(id: number): Seal {
  const f = fort(id), box = f.seal?.at(-1);
  if (!box) throw new Error(`fort ${id} has no seal`);
  const c = mid(f.courtyard);
  return { box, at: mid(box), up: beyondSeal(box, J)[4].z > box.max.z ? 1 : -1, shelf: info.shelfIndex(c.x, c.z) };
}
const cellOf = (q: XZ): number => {
  const g = info.grid;
  return Math.round((q.z - g.originZ) / g.cellSize) * g.cols + Math.round((q.x - g.originX) / g.cellSize);
};
/** PAST A SEAL: through its opening or over it; or on his feet, within 80 m of it, on the next shelf of ground at that shelf's height. */
const pastSeal = (id: number): Rule => {
  const s = sealOf(id), half = (s.box.max.x - s.box.min.x) / 2 + 3;
  return (p) => {
    const q = p.pos, on = s.up > 0 ? q.z - s.box.max.z : s.box.min.z - q.z;
    if (on > 0.9 && on < 30 && Math.abs(q.x - s.at.x) < half && q.y > s.box.min.y - 3) return `past the seal of fort ${id}`;
    if (p.body.mode === 'ground' && flat(q, s.at) < 80 && info.shelfIndex(q.x, q.z) > s.shelf && q.y >= info.shelf(q.x, q.z) - 2 && info.pathD[cellOf(q)] > 2.5) return `up on the ground beyond fort ${id}`;
    return null;
  };
};
/** OUT OF A SHUT COURT: a metre outside the fort's own box (its wards stand 0.4 m outside it) */
const outOfCourt = (id: number): Rule => {
  const b = fort(id).bounds;
  return ({ pos: q }) => (q.x < b.min.x - 1 || q.x > b.max.x + 1 || q.z < b.min.z - 1 || q.z > b.max.z + 1 ? `out of the shut court of fort ${id}` : null);
};
const inside = (b: Box3, what: string): Rule => ({ pos }) => (holds(b, pos) ? what : null);
const any = (...rules: Rule[]): Rule => (p) => { for (const r of rules) { const s = r(p); if (s) return s; } return null; };

// ------------------------------------------------------------------------------------------------ where he starts, and at what he runs
/** on the road 7 to 26 m before a seal */
function beforeSeal(s: Seal): (rng: Rng) => Vec3 {
  const chain = chainOfLevel(J);
  let at = 0;
  chain.forEach((q, i) => { if (flat(q, s.at) < flat(chain[at], s.at)) at = i; });
  const line: Vec3[] = [];
  for (let i = at + 1; i > 0; i--) {
    const a = chain[Math.min(i, chain.length - 1)], b = chain[i - 1], n = Math.max(1, Math.ceil(flat(a, b)));
    for (let k = 0; k < n; k++) {
      const q = { x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n, z: a.z + ((b.z - a.z) * k) / n }, d = flat(q, s.at);
      if (d >= 7 && d <= 26 && (s.up > 0 ? q.z < s.box.min.z - 1 : q.z > s.box.max.z + 1)) line.push(q);
    }
    if (flat(b, s.at) > 60) break;
  }
  if (!line.length) throw new Error(`no road before the seal at ${show(s.at)}`);
  return (rng) => { const q = rng.pick(line); return { x: q.x + rng.range(-1.5, 1.5), y: q.y + 1, z: q.z + rng.range(-1.5, 1.5) }; };
}
/** the foot of the next shelf within 40 m of a seal: every vertex of the arena's own ground beside it */
function shelfLine(s: Seal): XZ[] {
  const g = info.grid, cs = g.cellSize, out: XZ[] = [];
  const snap = (v: number, o: number) => o + Math.round((v - o) / cs) * cs;
  for (let x = snap(s.at.x - 40, g.originX); x <= s.at.x + 40; x += cs)
    for (let z = snap(s.at.z - 40, g.originZ); z <= s.at.z + 40; z += cs) {
      if (flat({ x, z }, s.at) > 40 || info.shelfIndex(x, z) > s.shelf) continue;
      if ([[cs, 0], [-cs, 0], [0, cs], [0, -cs]].some(([a, b]) => info.shelfIndex(x + a, z + b) > s.shelf && info.pathD[cellOf({ x: x + a, z: z + b })] > 3)) out.push({ x, z });
    }
  if (!out.length) throw new Error(`no higher ground beside the seal at ${show(s.at)}`);
  return out;
}
/** runs at a seal: two in three at the seal itself, one at the higher ground beside it. `r`: the rig, with this seal shut or not */
function atSeal(r: Rig, id: number, runs: number, t: Tally): void {
  const s = sealOf(id), from = beforeSeal(s), line = shelfLine(s), rule = any(pastSeal(id), offMap(r.ph));
  for (let k = 0; k < runs; k++) {
    const rng = new Rng(1000 * id + k), foot = rng.pick(line);
    const aim = k % 3 === 1 ? near(foot, 5) : near({ x: s.at.x, z: s.at.z + s.up * 3 }, 5);
    t.add(`seal ${id}, run ${k}`, r.start(rng, from) && r.run(rng, aim, rule, { chain: k % 3 === 2 }));
  }
}
/** runs in a court with its gate shut: at the gate, at the way out behind him, and at any point of its walls */
function inShutCourt(r: Rig, id: number, runs: number, t: Tally): void {
  const f = fort(id), b = f.bounds, c = mid(f.courtyard), doors = [f.gate, f.seal?.at(-1)].filter((q): q is Box3 => !!q).map((q) => past(c, mid(q), 4));
  for (let k = 0; k < runs; k++) {
    const rng = new Rng(2000 * id + k), u = rng.next(), side = rng.int(0, 3);
    const wall: XZ = side < 2 ? { x: b.min.x + (b.max.x - b.min.x) * u, z: side ? b.max.z + 3 : b.min.z - 3 } : { x: side === 2 ? b.min.x - 3 : b.max.x + 3, z: b.min.z + (b.max.z - b.min.z) * u };
    const aim = k % 3 === 0 ? near(doors[(k / 3) % doors.length], 3) : near(wall, 4);
    t.add(`court ${id}, run ${k}`, r.start(rng, inCourt(f.courtyard)) && r.run(rng, aim, any(outOfCourt(id), offMap(r.ph)), { chain: k % 3 === 2 }));
  }
}

// ------------------------------------------------------------------------------------------------ the search
describe('the journey searched at random: nobody gets out, nobody is stuck (seed 1)', () => {
  it.each([1, 2, 3])('(a) the seal of fort %i, from the road and the ground before it', (id) => {
    const t = new Tally();
    atSeal(open, id, RUNS.seal, t);
    t.clean(`seal ${id}`, RUNS.seal);
  }, T);

  it.each([2, 3, 4])('(a) the court of fort %i, its gate and wards shut on him', (id) => {
    expect(fight.shut(fort(id)), 'the gate shuts behind him').toBe(true);
    const t = new Tally();
    inShutCourt(fight, id, RUNS.court, t);
    t.clean(`court ${id}`, RUNS.court);
  }, T);

  it("(a) the way to the Shogun: the palace's first gate from the court before it, and his doors from the forecourt", () => {
    const first = barred(1), doors = barred(8), t = new Tally();
    const rows = [
      { what: 'gate 1', g: first, seed: 5000, rule: any(inside(barred(2).court, "in the drill yard past the palace's shut first gate"), offMap(open.ph)) },
      { what: 'gate 8', g: doors, seed: 5100, rule: any(inside(fort(4).courtyard, "in the Shogun's hall past its shut doors"), offMap(open.ph)) },
    ];
    for (const { what, g, seed, rule } of rows) for (let k = 0; k < RUNS.approach; k++) {
      const rng = new Rng(seed + k), to = past(mid(g.court), mid(g.bar[0]), 4);
      t.add(`${what}, run ${k}`, open.start(rng, inCourt(g.court), (q) => !holds(barred(2).court, q)) && open.run(rng, near(to, k % 2 ? 12 : 4), rule, { chain: k % 3 === 2 }));
    }
    t.clean('the way to the Shogun', 2 * RUNS.approach);
  }, T);

  it('(b) both sides of the valley, all along the road, in every leg', () => {
    const t = new Tally(), legs = new Set<number>(), seals = [1, 2, 3].map((id) => ({ ...sealOf(id), rule: pastSeal(id) })), map = offMap(open.ph);
    road.forEach((spots, n) => {
      for (const side of [-1, 1] as const) {
        const rng = new Rng(7000 + 2 * n + (side + 1) / 2);
        let leg = 0;
        const at = open.start(rng, () => { const q = rng.pick(spots); leg = q.leg; return { x: q.x + rng.range(-1, 1), y: q.y + 1, z: q.z + rng.range(-1, 1) }; }, () => !map(open.p));
        const what = `${side < 0 ? 'west' : 'east'} side, z ${Math.floor(spots[0].z / EVERY) * EVERY}`;
        if (!at) { t.add(what, null); continue; }
        legs.add(leg);
        // (whoever starts before a seal may not end past it)
        const rules = seals.filter((s) => at.z < s.box.min.z && info.shelfIndex(at.x, at.z) <= s.shelf).map((s) => s.rule);
        const edge = side < 0 ? J.bounds.min.x : J.bounds.max.x;
        t.add(what, open.run(rng, (r) => ({ x: edge, z: at.z + r.range(-25, 25) }), any(map, ...rules), { chain: (n + (side + 1) / 2) % 3 === 2 }));
      }
    });
    t.say('the sides');
    expect(t.out.slice(0, 8), 'out').toEqual([]);
    expect(t.stuck.slice(0, 8), 'stuck').toEqual([]);
    // (a stretch whose road runs only where he cannot be put down is left out, and named above: no more than one run in ten)
    expect(t.nowhere.length).toBeLessThanOrEqual(road.length / 5);
    expect(t.runs, 'runs made').toBeGreaterThan(60);
    expect([1, 2, 3, 4].filter((l) => !legs.has(l)), 'legs with no run').toEqual([]);
  }, T);

  it("(c) the Bandit King's camp: his court, the banks outside its walls, both sides of the foot of the King's wall in the east", () => {
    const t = new Tally(), f = fort(1), b = f.bounds, rule = any(pastSeal(1), offMap(open.ph));
    const wall = J.solids.filter((s) => s.tag === 'king-wall' && s.box.max.z - s.box.min.z > 4).map((s) => s.box);
    expect(wall.length, "the King's wall is there").toBeGreaterThan(0);
    // (the places the camp's old test walked from: under the east bank, the ditch and the hill's toe in the south)
    const banks: XZ[] = [{ x: 17.6, z: -123 }, { x: 19, z: -140 }, { x: 19, z: -155 }, { x: -10, z: -164 }, { x: -31.6, z: -165.6 }, { x: -36, z: -165.6 }, { x: -26, z: -165.6 }, { x: 19.5, z: -121 }];
    for (let k = 0; k < RUNS.camp; k++) {
      const chain = k % 3 === 2;
      let rng = new Rng(8000 + k);
      const over = { x: rng.chance(0.5) ? b.min.x - 4 : b.max.x + 4, z: rng.range(b.min.z, b.max.z) };
      t.add(`his court, run ${k}`, open.start(rng, inCourt(f.courtyard)) && open.run(rng, near(over, 6), rule, { chain }));
      rng = new Rng(8100 + k);
      const bank = banks[k % banks.length];
      t.add(`the banks, run ${k}`, open.start(rng, (r) => ({ x: bank.x + r.range(-3, 3), y: 7, z: bank.z + r.range(-3, 3) })) && open.run(rng, near(k % 2 ? mid(b) : bank, 6), rule, { chain }));
      rng = new Rng(8200 + k);
      const side = k % 2 ? 1 : -1;
      const foot = (r: Rng): Vec3 => {
        const piece = r.pick(wall), q = { x: side < 0 ? piece.min.x - r.range(0.4, 1.5) : piece.max.x + r.range(0.4, 1.5), z: r.range(piece.min.z, piece.max.z) };
        return { ...q, y: open.ph.terrainHeight(q.x, q.z) + 1 };
      };
      const at = open.start(rng, foot);
      t.add(`the King's wall ${side < 0 ? 'west' : 'east'}, run ${k}`, at && open.run(rng, near({ x: at.x - 2 * side, z: at.z }, 6), rule, { chain }));
    }
    t.clean('the camp', 3 * RUNS.camp);
  }, T);
});

// ------------------------------------------------------------------------------------------------ the controls
describe('the rules bite: the same runs on the level with one thing broken', () => {
  it("rule 1, a gap in a gate: with the King's seal taken away he is out past it", () => {
    const t = new Tally();
    atSeal(rig({ ...J, forts: J.forts.map((f) => (f.id === 1 ? { ...f, seal: [] } : f)) }), 1, RUNS.control, t);
    t.say("CONTROL, the King's seal away");
    expect(t.out.filter((s) => s.includes('fort 1')).length).toBeGreaterThan(0);
  }, T);

  it("rule 1, a court left open: with the Empress's gate and wards not shut he is out of it", () => {
    const t = new Tally();
    inShutCourt(open, 2, RUNS.control, t);
    t.say("CONTROL, the Empress's court open");
    expect(t.out.filter((s) => s.includes('fort 2')).length).toBeGreaterThan(0);
  }, T);

  it("rule 1, a gap in the valley's side: a way cut level from the road to the edge takes him off the map", () => {
    // the shortest such way that meets no fort
    const HALF = 14, g = J.terrain;
    let best: { q: Vec3; side: 1 | -1; lane: Box3; long: number } | null = null;
    for (const q of road.flat()) for (const side of [-1, 1] as const) {
      const edge = side < 0 ? J.bounds.min.x : J.bounds.max.x, long = Math.abs(edge - q.x);
      if (best && long >= best.long) continue;
      const lane = box3(Math.min(q.x - side * 6, edge), -100, q.z - HALF, Math.max(q.x - side * 6, edge), 200, q.z + HALF);
      if (lane.min.z < spawnGate + 10 || J.forts.some((f) => boxesOverlap(f.bounds, lane)) || (J.barredGates ?? []).some((b) => b.bar.some((o) => boxesOverlap(o, lane))) || J.forts.some((f) => f.seal?.some((o) => boxesOverlap(o, lane)))) continue;
      best = { q, side, lane, long };
    }
    const { q, side, lane, long } = best!;
    const heights = g.heights.map((h, i) => {
      const x = g.originX + (i % g.cols) * g.cellSize, z = g.originZ + Math.floor(i / g.cols) * g.cellSize;
      return x >= lane.min.x && x <= lane.max.x && z >= lane.min.z && z <= lane.max.z ? q.y : h;
    });
    const cut = rig({ ...J, terrain: { ...g, heights }, rivers: [], solids: J.solids.filter((s) => !boxesOverlap(s.box, lane)), zones: J.zones.filter((z) => !boxesOverlap(z.box, lane)) });
    const t = new Tally();
    for (let k = 0; k < RUNS.control; k++) {
      const rng = new Rng(9000 + k);
      const at = cut.start(rng, (r) => ({ x: q.x + r.range(-1, 1), y: q.y + 1, z: q.z + r.range(-2, 2) }));
      t.add(`the gap, run ${k}`, at && cut.run(rng, (r) => ({ x: side < 0 ? J.bounds.min.x : J.bounds.max.x, z: q.z + r.range(-6, 6) }), offMap(cut.ph), { ticks: 1500 }));
    }
    t.say(`CONTROL, a gap ${long.toFixed(0)} m long from ${show(q)} ${side < 0 ? 'west' : 'east'}`);
    expect(t.out.filter((s) => s.includes('over the edge')).length).toBeGreaterThan(0);
  }, T);

  it('rule 2, a pit: three walls against a shut seal hold him, and every run says so', () => {
    // 1.2 m square, its fourth side the seal's own leaves, 40 m high
    const s = sealOf(1), face = s.up > 0 ? s.box.min.z : s.box.max.z, x = s.at.x, IN = 0.6, W = 0.5;
    const z = (d: number) => face - s.up * d; // d m before the leaves
    const y = open.ph.terrainHeight(x, z(IN)), wall = (x0: number, x1: number, d0: number, d1: number): Box3 => box3(x0, y - 2, Math.min(z(d0), z(d1)), x1, y + 40, Math.max(z(d0), z(d1)));
    const walls = [wall(x - IN - W, x - IN, 0, 2 * IN + W), wall(x + IN, x + IN + W, 0, 2 * IN + W), wall(x - IN, x + IN, 2 * IN, 2 * IN + W)];
    const pit = rig({ ...J, solids: [...J.solids, ...walls.map((box, i): Solid => ({ id: 990_000 + i, box, material: 'stone', tag: 'test-pit' }))] });
    const t = new Tally();
    for (let k = 0; k < RUNS.pit; k++) {
      const rng = new Rng(9100 + k);
      t.add(`the pit, run ${k}`, pit.put({ x, z: z(IN) }, y + 1) ? pit.run(rng, near({ x, z: z(-3) }, 5), any(pastSeal(1), offMap(pit.ph)), { chain: k === 2 }) : null);
    }
    t.say('CONTROL, the pit');
    expect(t.nowhere).toEqual([]);
    expect(t.out).toEqual([]);
    expect(t.stuck.length).toBe(RUNS.pit);
  }, T);

  it("rule 2, the Lead's words on written tracks: two seconds in the air hang, four changes shake, three do not, and neither does whoever moves on", () => {
    const track = (off: (k: number) => boolean, step = 0) => lastTwo(Array.from({ length: TWO_S }, (_, k) => ({ q: { x: k * step, y: 0, z: 0 }, off: off(k) })));
    expect(track(() => true)).toBe('HANG');
    expect(track((k) => k > 0)).toBeNull();
    expect(track((k) => k % 48 >= 24)).toBe('SHAKE'); // (changes at 24, 48, 72 and 96)
    expect(track((k) => k % 60 >= 30)).toBeNull(); // (at 30, 60 and 90)
    expect(track(() => false)).toBeNull();
    expect(track(() => true, 0.01)).toBeNull(); // (1.2 m in the two seconds)
  });
});
