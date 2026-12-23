// THE CULVERT's TWO STONE FRONTS (`moatFronts.ts`), on the finished journey with the moat dug, seeds 1 to 3, with the real player and no enemies.
// Each row has a control beside it, which shows that its measure can see the fault it looks for:
//  a. off is off, and on, two solids are added and nothing else changes;
//  b. the blocks close with the ground and the causeway, and the road through the breach is as wide as it was;
//  c. out of the water in front of each block he walks up the bank beside it on to the road, a direction held, never a jump;
//  d. nobody is held in the corners, at the edges or on the tops;
//  e. no new way on to the fort's wall.
// The switch is on only while a level is built. THE WATER is a step of its own: where the level has none yet, the test lays still water in its copy.
import { afterAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, type River, type Solid } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, type Box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { inp, type InputSpec } from '../../mechanics/player/testkit';
import { BANDIT_MOAT, BANDIT_MOAT_LAST, BANDIT_MOAT_ON, hasBanditMoat } from '../banditMoat';
import { type Closure, CLOSURE_OPTS, reachClosure } from './closure';
import { buildJourney } from './journey';
import { addMoatFronts, MOAT_FRONTS, moatFrontWall } from './moatFronts';
import { reachFrom, searched } from './reachPins.testkit';
import { SAKURA_MAZE_ON } from '../journey/sakuraMaze';
import { SAKURA_GROUND_ON } from '../sakuraGround';

// (THE SAKURA MAZE OFF here, with its ground: the moat is proven on the level without it. The two together are NOT proven: with the maze on, rows of the moat's ground and player tests are red
// (23 December). Before the moat is switched on it is built and tried with the maze, and this goes)
const mazeWas = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on];
SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = false;
afterAll(() => { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on] = mazeWas; });

const SEEDS = [1, 2, 3];
const T = 1_800_000;
const BODY = 0.35;
const ROAD = BANDIT_MOAT.floor;
const [C0, C1] = BANDIT_MOAT.north.causeway;
/** the stones laid last, on the lowest free numbers (lateEdits.test.ts compares them so too) */
const COPING = new Set(['ledge-cap', 'gatehouse-coping']);
type Front = (typeof BANDIT_MOAT.fronts)[number];
const isFront = (s: Solid) => s.tag === MOAT_FRONTS.tag;
const say = (row: string, seed: number, text: string) => console.log(`FRONTS ${row} seed ${seed}: ${text}`);
const at3 = (p: Vec3) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;

/** which side of the causeway: `s` points from the block out over the water (-1 west, 1 east); its sheer face, and its face to the causeway */
const sides = ([x0, z0, x1, z1]: Front) => (x1 <= C0 ? { name: 'west', s: -1, outer: x0, inner: x1, z0, z1 } : { name: 'east', s: 1, outer: x1, inner: x0, z0, z1 });

function journey(seed: number, moat: boolean): Level {
  const was = BANDIT_MOAT_ON.on;
  BANDIT_MOAT_ON.on = moat;
  try {
    return buildJourney(seed);
  } finally {
    BANDIT_MOAT_ON.on = was;
  }
}
/** the same level with these stones more (the solids' list is the copy's own) */
const plus = (level: Level, ...boxes: Box3[]): Level => ({
  ...level,
  solids: [...level.solids, ...boxes.map((box, i): Solid => ({ id: 99_900 + i, box, material: 'stone', tag: 'test-stone' }))],
});

interface Made {
  /** with the fronts, and the same level without them */
  L: Level;
  bare: Level;
  water: string;
  /** the build had the fronts already (`buildJourney` calls `addMoatFronts`) */
  built: boolean;
  /** ids of the solids the digging took away (`applyBanditMoat`) */
  cleared: number[];
}
const cache = new Map<number, Made>();
function made(seed: number): Made {
  const had = cache.get(seed);
  if (had) return had;
  const level = journey(seed, true);
  const cleared = (BANDIT_MOAT_LAST.cleared?.solids ?? []).map((s) => s.id);
  const built = level.solids.some(isFront);
  let rivers = level.rivers;
  let water = "the level's own water";
  if (!new PhysicsWorld(level).waterAt(-12, -116)) {
    // still water as the repo makes it (the paddies): one straight record, no flow, flat. 2.5 m to either side of the bed row: up to where both
    // banks come out of it; `waterAt` leaves out whatever ground is higher
    const N = BANDIT_MOAT.north;
    const still: River = { points: [{ x: N.x0, y: N.bed[0] }, { x: N.x1, y: N.bed[0] }], widths: [5, 5], surfaceY: [BANDIT_MOAT.water, BANDIT_MOAT.water], flow: 0 };
    rivers = [...rivers, still];
    water = "the test's own still water";
  }
  const base: Level = { ...level, rivers, spawns: { ...level.spawns, enemies: [] } };
  const L: Level = { ...base, solids: [...level.solids] };
  if (!built) addMoatFronts(L);
  const out: Made = { L, bare: { ...base, solids: level.solids.filter((s) => !isFront(s)) }, water, built, cleared };
  cache.set(seed, out);
  return out;
}

/** the real player in one simulation, put down again for every try */
function walker(level: Level) {
  const sim = new Sim(level);
  const p = createPlayer({ spawn: { ...level.spawns.player }, yaw: 0 });
  sim.add(p);
  const seen = { jumps: 0, stuck: 0 };
  sim.events.on('jump', () => void seen.jumps++);
  sim.events.on('playerReturned', (e) => { if (e.reason === 'unstuck') seen.stuck++; });
  const ph = sim.physics;
  return {
    p,
    ph,
    seen,
    /** the highest thing under his whole footprint, looking down from `from` */
    support(x: number, z: number, from: number): number {
      let y = -Infinity;
      for (const [dx, dz] of [[0, 0], [BODY, BODY], [-BODY, BODY], [BODY, -BODY], [-BODY, -BODY]]) y = Math.max(y, ph.groundHeight(x + dx, z + dz, from).y);
      return y;
    },
    put(at: Vec3): void {
      p.respawn({ ...at }, sim.context(emptyInput(), FIXED_DT));
      Object.assign(p.pos, at); // (exactly there: a respawn may set him down on what is under him)
      Object.assign(p.vel, { x: 0, y: 0, z: 0 });
      seen.jumps = seen.stuck = 0;
    },
    /** up to `ticks` steps with `spec` held; true as soon as `done` */
    run(ticks: number, spec: InputSpec, done: () => boolean = () => false): boolean {
      for (let i = 0; i < ticks; i++) {
        sim.step(inp(spec), FIXED_DT);
        if (done()) return true;
      }
      return false;
    },
  };
}
type Walker = ReturnType<typeof walker>;
const HEADINGS = Array.from({ length: 72 }, (_, k) => (k * Math.PI) / 36);

// ------------------------------------------------------------------------------------------------ a
/** what became of the solids that were there before, by id; the new ones; ids more than one solid has */
function changes(before: readonly Solid[], after: readonly Solid[]) {
  const text = (s: Solid) => JSON.stringify(s);
  const left = new Map<string, number>();
  for (const s of after) left.set(text(s), (left.get(text(s)) ?? 0) + 1);
  let changed = 0;
  for (const s of before) {
    const n = left.get(text(s)) ?? 0;
    if (n > 0) left.set(text(s), n - 1);
    else changed++;
  }
  return { changed, added: after.length - before.length, clash: after.length - new Set(after.map((s) => s.id)).size };
}

// ------------------------------------------------------------------------------------------------ b
/** a block against the ground and the causeway: the highest ground inside it over its top, its foot under the lowest ground along its outline, and
 *  the widest gap (up to 1 m) between its inner face and the first thing as high as the road */
function fit(level: Level, block: Box3) {
  const ph = new PhysicsWorld(level);
  const line = (a: number, b: number, step: number) => {
    const n = Math.ceil((b - a) / step - 1e-9);
    return Array.from({ length: n + 1 }, (_, i) => Math.min(b, a + i * step));
  };
  const xs = line(block.min.x, block.max.x, 0.25), zs = line(block.min.z, block.max.z, 0.25);
  let high = -Infinity, low = Infinity;
  xs.forEach((x, i) => zs.forEach((z, j) => {
    const h = ph.terrain.height(x, z);
    high = Math.max(high, h);
    if (i === 0 || j === 0 || i === xs.length - 1 || j === zs.length - 1) low = Math.min(low, h);
  }));
  const west = block.max.x < (C0 + C1) / 2;
  const [face, dir] = west ? [block.max.x, 1] : [block.min.x, -1];
  const near = level.solids.filter((s) => !isFront(s) && s.box.max.y >= ROAD - 0.05 && s.box.min.y < ROAD && s.box.max.x > C0 - 2 && s.box.min.x < C1 + 2 && s.box.max.z > block.min.z - 1 && s.box.min.z < block.max.z + 1);
  let gap = 0;
  for (const z of line(block.min.z, block.max.z, 0.1)) {
    let d = 0;
    for (; d < 1; d += 0.01) {
      const x = face + dir * d;
      if (ph.terrain.height(x, z) >= ROAD - 0.05) break;
      if (near.some((s) => x >= s.box.min.x && x <= s.box.max.x && z >= s.box.min.z && z <= s.box.max.z)) break;
    }
    gap = Math.max(gap, d);
  }
  return { over: high - block.max.y, under: low - block.min.y, gap };
}
const onRoad = (level: Level) =>
  level.solids.filter((s) => s.box.min.x < C1 - 1e-6 && s.box.max.x > C0 + 1e-6 && s.box.min.z < -110 - 1e-6 && s.box.max.z > -118 + 1e-6 && s.box.max.y > ROAD - 1 && s.box.min.y < ROAD + 6).map((s) => s.id).sort((a, b) => a - b);
/** from the road through the breach into the court and back, along x: did he, without a jump? */
function throughBreach(w: Walker, x: number): boolean {
  w.put({ x, y: w.support(x, -110.5, ROAD + 2) + 0.02, z: -110.5 });
  w.run(20, {});
  const into = w.run(600, { yaw: Math.PI, down: ['forward'] }, () => w.p.pos.z <= -124.5);
  return into && w.run(600, { yaw: 0, down: ['forward'] }, () => w.p.pos.z >= -110.5) && w.seen.jumps === 0;
}

// ------------------------------------------------------------------------------------------------ c
/** three places in the water in front of a block's sheer face, 5 cm clear of it */
function wetPlaces(ph: PhysicsWorld, front: Front): { x: number; z: number }[] {
  const { s, outer, z0, z1 } = sides(front);
  const x = outer + s * (BODY + 0.05);
  const wet: number[] = [];
  for (let z = z0; z <= z1 + 1e-9; z += 0.05) if (ph.waterAt(x, z)) wet.push(z);
  if (!wet.length) throw new Error(`no water in front of the front at x ${outer}`);
  const [a, b] = [wet[0], wet[wet.length - 1]];
  return [1 / 6, 1 / 2, 5 / 6].map((k) => ({ x, z: a + (b - a) * k }));
}
/** of the 72 directions, those that take him from there up the bank beside the block to the road's height, within 5 s and without a jump. BESIDE: at
 *  most 6 m out from the block (the moat's other way out, `BANDIT_MOAT.out`, is further west and does not count) */
function waysUp(w: Walker, front: Front, from: { x: number; z: number }): number[] {
  const { s, outer, z1 } = sides(front);
  const [lo, hi] = s < 0 ? [outer - 6, C1] : [C0, outer + 6];
  const y = w.support(from.x, from.z, MOAT_FRONTS.top - 0.5) + 0.02;
  return HEADINGS.filter((yaw) => {
    w.put({ x: from.x, y, z: from.z });
    const p = w.p.pos;
    return w.run(300, { yaw, down: ['forward'] }, () => w.p.motor.grounded && p.y >= ROAD - 0.1 && p.z >= z1 && p.x >= lo && p.x <= hi) && w.seen.jumps === 0;
  });
}

// ------------------------------------------------------------------------------------------------ d
/** HELD: some 2 s in which he never gets 0.75 m from where they began, off his feet for all of them or with at least four changes between on his feet
 *  and off them (a hang or a shake: the lead's word; a run against a wall keeps him on his feet). Swimming counts as on his feet. The game's own rescue counts as held too */
const HOLD = { ticks: 120, near: 0.75, changes: 4 };
function heldAt(w: Walker, at: Vec3, yaw: number, sprint: boolean): string | null {
  w.put(at);
  const track: { x: number; y: number; z: number; on: boolean }[] = [];
  w.run(360, { yaw, down: sprint ? ['forward', 'sprint'] : ['forward'] }, () => {
    track.push({ ...w.p.pos, on: w.p.motor.grounded || w.p.motor.mode === 'swim' });
    return w.seen.stuck > 0;
  });
  if (w.seen.stuck > 0) return `rescued after ${(track.length * FIXED_DT).toFixed(1)} s`;
  for (let i = 0; i + HOLD.ticks <= track.length; i++) {
    const a = track[i];
    let j = i, changes = 0, stood = false;
    for (; j < i + HOLD.ticks; j++) {
      const q = track[j];
      if (Math.hypot(q.x - a.x, q.y - a.y, q.z - a.z) > HOLD.near) break;
      if (q.on) stood = true;
      if (j > i && track[j - 1].on !== q.on) changes++;
    }
    if (j === i + HOLD.ticks && (!stood || changes >= HOLD.changes)) return `${stood ? `${changes} changes between on and off his feet` : 'off his feet'} at ${at3(a)} from ${(i * FIXED_DT).toFixed(1)} s`;
  }
  return null;
}
/** where he is let fall, by the block: both sides of the corner with the north wall, the water, the sheer face's top edge, its end by the bank, the
 *  top, and the top's own corner between the wall and the breach's rubble */
function dropPlaces(w: Walker, front: Front): { name: string; at: Vec3 }[] {
  const { name, s, outer, inner, z0, z1 } = sides(front);
  const wet = wetPlaces(w.ph, front)[1];
  const off = BODY + 0.02;
  const spots: [string, number, number][] = [
    ['corner', outer + s * off, z0 + off],
    ['corner, a step out', outer + s * 0.8, z0 + 0.6],
    ['water', wet.x, wet.z],
    ['outer edge', outer, (z0 + z1) / 2],
    ['outer edge by the bank', outer, z1],
    ['top', (outer + inner) / 2, (z0 + z1) / 2],
    ['top, by the wall and the rubble', inner + s * off, z0 + off],
  ];
  // (1.2 m over the highest thing under him: from under 0.8 m the motor sets him down instead of letting him fall)
  return spots.map(([what, x, z]) => ({ name: `${name} ${what}`, at: { x, y: w.support(x, z, ROAD + 3) + 1.2, z } }));
}
/** the control's slot on a block's top: 0.8 m square, shut on four sides, its floor no footing */
function withSlot(level: Level, front: Front): { level: Level; at: Vec3 } {
  const x = (front[0] + front[2]) / 2, z = (front[1] + front[3]) / 2;
  const [h, t, y] = [0.4, 0.3, MOAT_FRONTS.top];
  const L = plus(level,
    box3(x - h - t, y, z - h - t, x - h, y + 6, z + h + t), box3(x + h, y, z - h - t, x + h + t, y + 6, z + h + t),
    box3(x - h, y, z - h - t, x + h, y + 6, z - h), box3(x - h, y, z + h, x + h, y + 6, z + h + t));
  L.solids.push({ id: 99_950, box: box3(x - h, y, z - h, x + h, y + 0.4, z + h), material: 'stone', tag: 'test-stone', slideTop: true });
  return { level: L, at: { x, y: y + 0.4 + 1.2, z } };
}

// ------------------------------------------------------------------------------------------------ e
const WALL_WALK = 12;
/** what the search is given to stand in the way (a gate, a seal, `fromTheRoad`'s fill): their tops are no places of the fort */
const PUT = 'door';
const fort1 = (level: Level) => level.forts.find((f) => f.id === 1)!;
const shut = (level: Level): Box3[] => { const f = fort1(level); return [...(f.gate ? [f.gate] : []), ...(f.seal ?? [])]; };
/** the places at or over the wall-walk's height inside the fort's bounds: those the search reached, and how many there are */
function high(level: Level, search: () => Closure): { reached: Set<string>; all: number } {
  const was = CLOSURE_OPTS.phase;
  CLOSURE_OPTS.phase = 'never';
  try {
    const b = fort1(level).bounds;
    const c = search();
    const reached = new Set<string>();
    let all = 0;
    c.nodes.forEach((n, i) => {
      if (n.solid?.tag === PUT || n.y < WALL_WALK - 1e-6 || n.x < b.min.x || n.x > b.max.x || n.z < b.min.z || n.z > b.max.z) return;
      all++;
      if (c.reached[i]) reached.add(`${n.x.toFixed(2)},${n.z.toFixed(2)},${n.y.toFixed(2)},${n.solid?.id ?? -1}`);
    });
    return { reached, all };
  } finally {
    CLOSURE_OPTS.phase = was;
  }
}
/** the search as every proof round this fort runs it: its bounds + 75 m, from the checkpoints and the start */
const fromAnywhere = (level: Level) => high(level, () => {
  const b = fort1(level).bounds;
  return reachFrom(level, { x0: b.min.x - 75, z0: b.min.z - 75, x1: b.max.x + 75, z1: b.max.z + 75 }, shut(level));
});
/** FROM OUTSIDE ONLY: the fort is filled up and its breach shut. What is left of it is the north wall's outer parapet, and the start is the road */
const fromTheRoad = (level: Level) => high(level, () => {
  const b = fort1(level).bounds;
  const [, face, , z1] = BANDIT_MOAT.fronts[0];
  const walls = BANDIT_MOAT.fronts.map((f) => moatFrontWall(level, f)!.box);
  const [x0, x1] = [Math.min(...walls.map((w) => w.min.x)), Math.max(...walls.map((w) => w.max.x))];
  const back = face - 0.75;
  const fill = [
    box3(b.min.x, -5, b.min.z, b.max.x, 60, back), // the court, the wall-walk, the towers
    box3(b.min.x, -5, back, x0, 60, face), box3(x1, -5, back, b.max.x, 60, face), // the two north towers' last strip
    box3(C0, -5, back, C1, 60, z1), // the breach and its rubble
  ];
  return searched(reachClosure(level, { x0: -40, z0: face - 4, x1: 20, z1: -105 }, [{ x: -2, y: ROAD, z: -110 }], [...shut(level), ...fill]), 'the road before the breach');
});
const fresh = (now: { reached: Set<string> }, was: { reached: Set<string> }) => [...now.reached].filter((k) => !was.reached.has(k));

describe("the two stone fronts of the culvert in the moat round the Bandit King's fort", () => {
  for (const seed of SEEDS)
    describe(`seed ${seed}`, () => {
      it('a. off is off; on, two solids more and nothing else changed', () => {
        const off = journey(seed, false);
        const n = off.solids.length;
        expect(hasBanditMoat(off.terrain)).toBe(false);
        expect(addMoatFronts(off)).toEqual([]);
        expect(off.solids.length).toBe(n);
        expect(off.solids.filter(isFront)).toEqual([]);

        const { L, bare, built, cleared } = made(seed);
        expect(hasBanditMoat(L.terrain)).toBe(true);
        // THE MOAT MOVES NO NUMBER: every solid of the level without it stands in the level with it, the same to the last field, but those the digging took away.
        // The copings' stones alone are compared by all but their number: they are built last and take the lowest free ones, and a tree the digging takes frees one
        const key = (s: Solid) => JSON.stringify(COPING.has(s.tag ?? '') ? { ...s, id: 0 } : s);
        const missing = (level: Level) => { // (each as often as it is there, so that two of one shape cannot stand for each other)
          const there = new Map<string, number>();
          for (const s of level.solids) there.set(key(s), (there.get(key(s)) ?? 0) + 1);
          return off.solids.filter((s) => { const n = there.get(key(s)) ?? 0; there.set(key(s), n - 1); return n < 1 && !cleared.includes(s.id); }).map((s) => `${s.tag ?? s.material} ${s.id}`);
        };
        const other = missing(L);
        const exact = new Set(L.solids.map((s) => JSON.stringify(s)));
        const renumbered = off.solids.filter((s) => COPING.has(s.tag ?? '') && !exact.has(JSON.stringify(s))).length;
        // the control: one stone of a coping 10 cm further on, one gone
        const stones = L.solids.filter((s) => COPING.has(s.tag ?? ''));
        const moved = missing({ ...L, solids: L.solids.map((s) => (s === stones[0] ? { ...s, box: box3(s.box.min.x + 0.1, s.box.min.y, s.box.min.z, s.box.max.x + 0.1, s.box.max.y, s.box.max.z) } : s)) }).length;
        const gone = missing({ ...L, solids: L.solids.filter((s) => s !== stones[1]) }).length;
        say('a', seed, `the level without the moat: ${off.solids.length} solids, ${cleared.length} taken away by the digging, ${renumbered} of ${stones.length} coping stones with another number, ${other.length} others changed or renumbered${other.length ? `: ${other.slice(0, 12).join(', ')}` : ''}; control: a stone moved ${moved}, a stone gone ${gone}`);
        expect(other.slice(0, 12)).toEqual([]);
        expect([moved, gone]).toEqual([1, 1]);
        const before = structuredClone(bare.solids);
        // (called on a copy without them too, so that this row is the function's own also once `buildJourney` calls it)
        const again: Level = { ...bare, solids: [...bare.solids] };
        const ids = addMoatFronts(again);
        const [got, mine] = [changes(before, L.solids), changes(before, again.solids)];
        // the control: one solid moved by a centimetre, and one more with an id somebody has
        const spoiled = structuredClone(L.solids);
        spoiled[0].box.min.x += 0.01;
        spoiled.push({ ...structuredClone(spoiled[1]), tag: 'test-stone' });
        const control = changes(before, spoiled);
        say('a', seed, `off: 0 added to ${n}; on (${built ? 'called by the build' : 'called by the test'}): ${got.added} added to ${before.length}, ids ${L.solids.filter(isFront).map((s) => s.id).join(' and ')}, ${got.changed} changed, ${got.clash} ids twice; control: ${control.added} added, ${control.changed} changed, ${control.clash} twice`);
        expect(got).toEqual({ changed: 0, added: 2, clash: 0 });
        expect(mine).toEqual({ changed: 0, added: 2, clash: 0 });
        expect(again.solids.filter(isFront).map((s) => s.id)).toEqual(ids);
        expect(L.solids.filter(isFront).length).toBe(2);
        // (the palace's coping stays the last solid of the list, and the two take none of the low ids, which other switches leave free or not)
        expect(L.solids[L.solids.length - 1]).toEqual(off.solids[off.solids.length - 1]);
        expect(L.solids.filter(isFront).every((s) => s.id < 0)).toBe(true);
        expect(control).toEqual({ changed: 1, added: 3, clash: 1 });
      }, T);

      it('b. the blocks close with the ground and the causeway, and the road keeps its width', () => {
        const { L, bare } = made(seed);
        const blocks = L.solids.filter(isFront);
        expect(blocks.length).toBe(BANDIT_MOAT.fronts.length);
        const lines: string[] = [];
        for (const front of BANDIT_MOAT.fronts) {
          const [x0, z0, x1, z1] = front;
          const block = blocks.find((s) => s.box.min.x === x0 && s.box.max.x === x1)!;
          expect(block, `the front at x ${x0}`).toBeDefined();
          expect([block.box.min.z, block.box.max.z]).toEqual([z0, z1]);
          expect(block.box.max.y).toBe(6.02);
          const wall = moatFrontWall(L, front)!;
          expect(wall, `the north wall beside x ${x0}`).toBeDefined();
          expect([block.material, block.group, block.leg]).toEqual(['stone', wall.group, wall.leg]);
          expect([!!block.climbable, !!block.slideTop]).toEqual([false, false]);
          const m = fit(L, block.box);
          // the control: the same block 20 cm out from the causeway, its top at 5.9 and its foot at 2.5
          const out = 0.2 * sides(front).s;
          const c = fit(L, box3(x0 + out, 2.5, z0, x1 + out, 5.9, z1));
          lines.push(`${sides(front).name}: ground ${m.over.toFixed(3)} over the top, foot ${m.under.toFixed(2)} under the lowest ground, gap ${(m.gap * 100).toFixed(0)} cm (control ${c.over.toFixed(3)}, ${c.under.toFixed(2)}, ${(c.gap * 100).toFixed(0)} cm)`);
          expect(m.over).toBeLessThanOrEqual(0);
          expect(m.under).toBeGreaterThanOrEqual(0.3);
          expect(m.gap).toBeLessThanOrEqual(0.02 + 1e-9);
          expect(c.over).toBeGreaterThan(0);
          expect(c.under).toBeLessThan(0.3);
          expect(c.gap).toBeGreaterThan(0.02 + 1e-9);
        }
        const wall = plus(L, box3(C0, 5, -119.5, C1, 14, -119)); // the controls: a wall across the breach, a stone on the road
        const stone = plus(L, box3(-3, 5, -113, -2, 7, -112));
        const [now, was] = [onRoad(L), onRoad(bare)];
        const xs = [C0 + 0.5, (C0 + C1) / 2, C1 - 0.5];
        const walk = (level: Level) => { const w = walker(level); return xs.filter((x) => throughBreach(w, x)).length; };
        const [walked, stopped] = [walk(L), walk(wall)];
        say('b', seed, `${lines.join('; ')}; on the road ${now.length} solids, ${was.length} without the blocks (control ${onRoad(stone).length}); through the breach and back ${walked} of ${xs.length} (control ${stopped})`);
        expect(now).toEqual(was);
        expect(onRoad(stone).length).toBe(was.length + 1);
        expect(walked).toBe(xs.length);
        expect(stopped).toBe(0);
      }, T);

      it('c. out of the water in front of each block he walks up the bank beside it to the road', () => {
        const { L, water } = made(seed);
        const lines: string[] = [];
        const bad: string[] = [];
        for (const front of BANDIT_MOAT.fronts) {
          const { name, s, outer, inner, z1 } = sides(front);
          const w = walker(L);
          // the control: a wall across that bank, from the causeway to 8 m out
          const [a, b] = [Math.min(inner, outer + s * 8), Math.max(inner, outer + s * 8)];
          const cw = walker(plus(L, box3(a, 2, z1, b, 16, z1 + 0.5)));
          const ways: number[] = [], walled: number[] = [];
          for (const from of wetPlaces(w.ph, front)) {
            ways.push(waysUp(w, front, from).length);
            walled.push(waysUp(cw, front, from).length);
            if (!ways[ways.length - 1]) bad.push(`${name}, from (${from.x.toFixed(2)}, ${from.z.toFixed(2)}): no direction`);
            if (walled[walled.length - 1]) bad.push(`${name}, from (${from.x.toFixed(2)}, ${from.z.toFixed(2)}): past the control's wall`);
          }
          lines.push(`${name} ${ways.join(', ')} (control ${walled.join(', ')})`);
        }
        say('c', seed, `${water}; directions of ${HEADINGS.length} that take him up to the road, from three places each: ${lines.join('; ')}`);
        expect(bad).toEqual([]);
      }, T);

      it('d. nobody is held in the corners, at the edges or on the tops', () => {
        const { L, bare, water } = made(seed);
        const w = walker(L);
        const held: { what: string; at: Vec3; yaw: number; sprint: boolean }[] = [];
        let tries = 0;
        for (const front of BANDIT_MOAT.fronts) for (const { name, at } of dropPlaces(w, front)) for (const sprint of [false, true]) for (const yaw of HEADINGS) {
          tries++;
          const how = heldAt(w, at, yaw, sprint);
          if (how) held.push({ what: `${name}, ${Math.round((yaw * 180) / Math.PI)}°${sprint ? ', sprinting' : ''}: ${how}`, at, yaw, sprint });
        }
        // (whose fault a hold is: the same try without the blocks)
        const wb = held.length ? walker(bare) : null;
        const alsoBare = wb ? held.filter((h) => heldAt(wb, h.at, h.yaw, h.sprint)).length : 0;
        const slot = withSlot(L, BANDIT_MOAT.fronts[0]);
        const sw = walker(slot.level);
        const some = HEADINGS.filter((_, k) => k % 9 === 0);
        const control = some.map((yaw) => heldAt(sw, slot.at, yaw, false)).filter((q) => q !== null);
        say('d', seed, `${water}; ${held.length} of ${tries} held${held.length ? ` (${alsoBare} of them without the blocks too): ${held.slice(0, 8).map((h) => h.what).join(' | ')}` : ''}; control, in a slot: ${control.length} of ${some.length} held, e.g. ${control[0] ?? 'none'}`);
        expect(control.length).toBe(some.length);
        expect(held.map((h) => h.what)).toEqual([]);
      }, T);

      // THE FORT IS MEANT TO BE CLIMBED: he has every high place of it without the blocks, by its stairs and from the road up the outside of the wall. So no
      // block can open a new one, and that is what this row holds: nothing is left up there that he does not reach. (Its control was a 4 m step on a block; it
      // could never open anything, for the same reason.) The control now: a pillar he cannot climb has to be missed. The real player: P6 in banditMoat.player.test.ts
      it('e. no new way on to the wall: he reaches nothing up there that he does not reach without the blocks', () => {
        const { L, bare } = made(seed);
        const b = fort1(L).bounds;
        const [x0, face] = BANDIT_MOAT.fronts[0];
        const [mx, mz] = [(b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2];
        const inside = plus(bare, box3(mx - 1, 0, mz - 1, mx + 1, 40, mz + 1));
        const outside = plus(bare, box3(x0 - 6, MOAT_FRONTS.wallTop, face - 0.75, x0 - 4, 40, face + 1)); // (on the parapet, past the fill)
        const [was, now, odd] = [bare, L, inside].map(fromAnywhere);
        const [wasOut, nowOut, oddOut] = [bare, L, outside].map(fromTheRoad);
        const left = (q: typeof was) => q.all - q.reached.size;
        say('e', seed, `from anywhere ${was.reached.size} of ${was.all} high places without the blocks, ${now.reached.size} of ${now.all} with them, ${left(odd)} missed with a pillar 40 m high (control); from the road, the fort filled up: ${wasOut.reached.size} of ${wasOut.all}, ${nowOut.reached.size} of ${nowOut.all}, ${left(oddOut)} missed (control)`);
        expect(left(was), 'missed without the blocks').toBe(0);
        // (from the road alone, the fort filled up, some stay out of reach, with the blocks as without: what counts is that no block opens one of them)
        expect(fresh(now, was)).toEqual([]);
        expect(fresh(nowOut, wasOut)).toEqual([]);
        expect(was.all).toBeGreaterThan(100);
        expect(wasOut.all).toBeGreaterThan(5);
        expect(left(odd)).toBeGreaterThan(0);
        expect(left(oddOut)).toBeGreaterThan(0);
        // (and a place that becomes reachable is seen: a step 1 m high, put where he already stands. The pillar cannot show that: what is missed there is its own top)
        const step = (q: typeof was) => { const [x, z, y] = [...q.reached][0].split(',').map(Number); return plus(bare, box3(x - 0.6, y, z - 0.6, x + 0.6, y + 1, z + 0.6)); };
        const seen = [fresh(fromAnywhere(step(was)), was).length, fresh(fromTheRoad(step(wasOut)), wasOut).length];
        say('e', seed, `control, a step on a place he reaches: ${seen.join(' and ')} new places`);
        expect(Math.min(...seen)).toBeGreaterThan(0);
      }, T);
    });
});
