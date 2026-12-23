// HOW HIGH CAN HE GET BETWEEN TWO FACING WALLS, AND ONTO WHICH EDGE CAN HE PULL HIMSELF UP? It extends ceiling.test.ts (a flat floor at y 0,
// one wall; every bin keeps its best flight and builds on it). One row a run, skipped unless NARROW=1:
//   ROW=gap    GAP=3 (m between the faces)  TALL=30 (their height)  DEPTH=20 (their length): his highest feet inside the gap and, for every
//              metre from the nearest open end, outside it. A try in which he stood on anything but the floor does not count.
//              TALL=4.7 DEPTH=1 CAP=0.3 is a real place, the side gates of the palace's first court.
//   ROW=ledge  WORLD=wall | corner  TOPS=8.8,8.7,... (m): which tops he ends up standing on
//   KIT=all | nophase | base    SECS=40    SEED=101
import { expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { box3, dist3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { createCombatKit } from '../combat';
import { climbRun, mutate, plan, type Plan } from './forestMoves';
import { createPlayer } from './index';
import { drawKick, kickRun, mutateKick, type KickPlan } from './kickMoves';
import { flatLevel } from './kickkit';
import { inp } from './testkit';
import { at, env, stands } from './valleyKit';

const ON = env.NARROW === '1';
const ROW = env.ROW ?? 'gap';
const GAP = Number(env.GAP ?? 3);
const TALL = Number(env.TALL ?? 30);
const DEPTH = Number(env.DEPTH ?? 20);
const WORLD = env.WORLD ?? 'wall';
const KIT = env.KIT ?? 'all';
const PHASE = KIT === 'all';
const SECS = Number(env.SECS ?? 40);
const SEED = Number(env.SEED ?? 101);
const TOPS = env.TOPS ? env.TOPS.split(',').map(Number) : Array.from({ length: 24 }, (_, i) => (88 - i) / 10);
const TIMEOUT = Math.max(900_000, SECS * 2000 + 120_000);
/** the longest one-step move that is not a Phase step (m) */
const JUMPY = 2.5;

let sd = SEED;
const rnd = (): number => (sd = (sd * 48271) % 2147483647) / 2147483647;

/** The flat floor with these walls, and the player on it. `c` is what happened since the last `start`. */
function world(walls: Solid[]) {
  const L = makeTestLevel();
  flatLevel(walls)(L);
  L.terrain = terrainFromFn(-80, -80, 2, 81, 81, () => 0);
  L.bounds = box3(-78, -30, -78, 78, 80, 78);
  L.spawns.player = { x: 0, y: 0, z: -8 };
  const kit = createCombatKit();
  if (KIT !== 'base') {
    kit.combat.ab.grant('berserk');
    kit.combat.ab.grant('fire');
  }
  if (PHASE) kit.combat.ab.grant('phase');
  const sim = new Sim(L);
  const p = createPlayer({ spawn: { x: 0, y: 0, z: -8 }, yaw: 0, combat: kit.combat });
  sim.add(p);
  const c = { steps: 0, far: 0, kicks: 0, counted: 0, stoodUp: false, returns: 0 };
  const plain = sim.step.bind(sim);
  sim.step = (input, dt) => {
    const a = { ...p.pos };
    const out = plain(input, dt);
    if (p.body.snapResult === 'applied') c.steps++;
    else c.far = Math.max(c.far, dist3(a, p.pos));
    const now = p.body.kickCount;
    if (now > c.counted) c.kicks += now - c.counted;
    // (back on the floor: a new airtime)
    if (now === 0 && p.pos.y < 0.5) c.kicks = 0;
    c.counted = now;
    if (p.motor.grounded && p.pos.y > 0.3) c.stoodUp = true;
    return out;
  };
  /** true = the place is free and he stands on the floor there */
  const start = (x: number, z: number, yaw: number): boolean => {
    const { radius: r, height } = BODY_SIZE.player;
    if (!sim.physics.isFree(box3(x - r, 0.02, z - r, x + r, 0.02 + height, z + r))) return false;
    p.respawn({ x, y: 0.02, z }, sim.context(inp({}), FIXED_DT));
    p.body.yaw = yaw;
    kit.combat.ab.refill();
    for (let k = 0; k < 6; k++) sim.step(inp({ yaw }), FIXED_DT);
    if (!stands(p) || Math.abs(p.pos.y) > 0.05 || Math.hypot(p.pos.x - x, p.pos.z - z) > 0.1) return false;
    Object.assign(c, { steps: 0, far: 0, kicks: 0, counted: p.body.kickCount, stoodUp: false, returns: p.unstuckReturns });
    return true;
  };
  /** he was moved by something that is no move of his: a jump in one step, or the unstuck net */
  const bad = (): boolean => c.far > JUMPY || p.unstuckReturns !== c.returns;
  return { sim, p, c, start, bad };
}

it.skipIf(!ON || ROW !== 'gap')(`between two walls: gap ${GAP}, tall ${TALL}, depth ${DEPTH}, ${KIT}`, () => {
  // the faces at x -GAP/2 and GAP/2, the walls from z 0 (the open end he starts at) to z DEPTH; straight across = +x
  const AXIS = Math.PI / 2;
  // CAP=0.3: a shedding coping on both walls, as in the palace (the faces under it are ordinary stone)
  const CAP = Number(env.CAP ?? 0);
  const caps: Solid[] = CAP
    ? [
        { id: 9003, box: box3(-GAP / 2 - 1, TALL, 0, -GAP / 2, TALL + CAP, DEPTH), material: 'stone', slideTop: true },
        { id: 9004, box: box3(GAP / 2, TALL, 0, GAP / 2 + 1, TALL + CAP, DEPTH), material: 'stone', slideTop: true },
      ]
    : [];
  const w = world([
    { id: 9001, box: box3(-GAP / 2 - 1, -1, 0, -GAP / 2, TALL, DEPTH), material: 'stone' },
    { id: 9002, box: box3(GAP / 2, -1, 0, GAP / 2 + 1, TALL, DEPTH), material: 'stone' },
    ...caps,
  ]);
  const { sim, p, c } = w;
  const room = GAP / 2 - BODY_SIZE.player.radius - 0.02;
  type Gene = { start: KickPlan['start']; kick: KickPlan } | { start: KickPlan['start']; climb: Plan };
  interface Best { y: number; at: string; kicks: number; gene: Gene }
  const OUT = 20;
  const best: (Best | null)[] = Array.from({ length: OUT + 1 }, () => null);
  const seen = new Array<number>(OUT + 1).fill(0);
  const byKicks: number[] = [];
  let top: Best | null = null;
  let turn = 0, tries = 0, thrown = 0, onTops = 0, withStep = 0, late = 0, mostKicks = 0;

  const fresh = (): Gene => {
    const g = drawKick(rnd, PHASE);
    const kind = Math.floor(rnd() * 4);
    if (kind === 0) return { start: { ...g.start, yaw: (rnd() - 0.5) * 2 * Math.PI }, climb: plan(rnd, turn, PHASE) };
    const kick = kind === 1 ? { ...g, kicks: 1 } : g;
    return { start: kick.start, kick };
  };
  const near = (g: Gene): Gene => {
    if ('climb' in g) return { start: { ...g.start, yaw: g.start.yaw + (rnd() - 0.5) * 0.3 }, climb: mutate(g.climb, rnd, PHASE) };
    const kick = mutateKick(g.kick, rnd, PHASE);
    return { start: kick.start, kick };
  };
  /** 0 = inside the gap (at any height), 1.. = outside, by the metre from the nearest open end; past the last bin: -1 */
  const binOf = (x: number, z: number): number => {
    const side = Math.max(0, Math.abs(x) - GAP / 2);
    if (side === 0 && z >= 0 && z <= DEPTH) return 0;
    const b = 1 + Math.floor(Math.hypot(side, Math.min(Math.abs(z), Math.abs(z - DEPTH))));
    return b <= OUT ? b : -1;
  };

  const t0 = Date.now();
  while (Date.now() - t0 < SECS * 1000) {
    const kept = best.filter((b): b is Best => !!b);
    const gene = turn++ % 3 && kept.length ? near(kept[Math.floor(rnd() * kept.length)].gene) : fresh();
    const s = gene.start;
    if (!w.start(s.across * room, s.along < 0 ? s.along : s.along * DEPTH, AXIS + s.yaw)) continue;
    tries++;
    const mine = new Map<number, Best>();
    const mineByKicks: number[] = [];
    const see = (): boolean => {
      const y = p.pos.y;
      mineByKicks[c.kicks] = Math.max(mineByKicks[c.kicks] ?? -Infinity, y);
      const b = binOf(p.pos.x, p.pos.z);
      const had = mine.get(b);
      if (had && y <= had.y) return false;
      mine.set(b, { y, at: `${at(p.pos)} ${p.motor.mode}`, kicks: c.kicks, gene });
      return false;
    };
    if ('climb' in gene) climbRun(sim, p, () => AXIS + s.yaw, () => gene.climb, new Map(), see, 1);
    else kickRun(sim, p, AXIS, gene.kick, see);
    if (w.bad()) {
      thrown++;
      continue;
    }
    if (c.stoodUp) {
      onTops++;
      continue;
    }
    if (c.steps) withStep++;
    mineByKicks.forEach((y, k) => {
      byKicks[k] = Math.max(byKicks[k] ?? -Infinity, y);
      mostKicks = Math.max(mostKicks, k);
    });
    for (const [b, v] of mine) {
      if (!top || v.y > top.y) {
        if (!top || v.y > top.y + 0.005) late = tries;
        top = v;
      }
      if (b < 0) continue;
      seen[b]++;
      const had = best[b];
      if (!had || v.y > had.y) best[b] = v;
    }
  }

  const champion = top as Best | null;
  console.log(`NARROW gap ${GAP} tall ${TALL} depth ${DEPTH}, ${KIT}, seed ${SEED}: ${tries} tries (${withStep} with a real Phase step, ${thrown} thrown out, ${onTops} stood on a top); his feet at most ${champion ? champion.y.toFixed(2) : '-'} m above the floor, last raised at try ${late}, with ${champion ? champion.kicks : 0} kicks`);
  console.log(`NARROW KICKS: best height by number of kicks really made: ${[0, 1, 2, 3, 4].map((k) => `${k}: ${byKicks[k] === undefined ? 'never' : byKicks[k].toFixed(2)}`).join(' ')}`);
  best.forEach((v, b) => {
    if (b === 0) console.log(`NARROW INSIDE: ${v ? `${v.y.toFixed(2)}, at ${v.at}, ${seen[b]} tries` : 'never there'}`);
    else console.log(`NARROW OUT ${b - 1}..${b} m: ${v ? `${v.y.toFixed(2)}, at ${v.at}, kicks ${v.kicks}, ${seen[b]} tries` : 'never there'}`);
  });
  if (champion) {
    const { start: s, ...how } = champion.gene;
    console.log(`NARROW KEYS: ${JSON.stringify({ x: s.across * room, z: s.along < 0 ? s.along : s.along * DEPTH, yaw: AXIS + s.yaw, ...how })}`);
  }
  expect(tries - thrown - onTops).toBeGreaterThan(100);
  if (GAP === 3 && TALL === 30 && DEPTH >= 5) expect(mostKicks).toBeGreaterThanOrEqual(2);
}, TIMEOUT);

it.skipIf(!ON || ROW !== 'ledge')(`onto which edge: ${WORLD}, ${KIT}`, () => {
  interface Gene { x: number; z: number; yaw: number; plan: Plan }
  // the flights that got highest at the wall, handed on from one height to the next; a try built on one of them replaces only that one
  const SLOTS = 12;
  const pool: { y: number; gene: Gene }[] = [];

  const measure = (h: number, secs: number): { stood: number; tries: number } => {
    const walls: Solid[] = [{ id: 9001, box: box3(-40, -1, 0, 40, h, 3), material: 'stone' }];
    if (WORLD === 'corner') walls.push({ id: 9002, box: box3(5, -1, -40, 6, 30, 0), material: 'stone' });
    const w = world(walls);
    const { sim, p, c } = w;
    let turn = 0, tries = 0, stood = 0, hung = 0, thrown = 0, withStep = 0, highest = -Infinity;
    const t0 = Date.now();
    while (stood < 5 && Date.now() - t0 < secs * 1000) {
      const slot = turn++ % 3 && pool.length ? Math.floor(rnd() * pool.length) : -1;
      const old = slot >= 0 ? pool[slot].gene : null;
      const gene: Gene = old
        ? { ...old, yaw: old.yaw + (rnd() - 0.5) * 0.3, plan: mutate(old.plan, rnd, PHASE) }
        : { x: (rnd() - 0.5) * 8, z: -0.4 - rnd() * 10, yaw: (rnd() - 0.5) * 2 * Math.PI, plan: plan(rnd, turn, PHASE) };
      if (!w.start(gene.x, gene.z, gene.yaw)) continue;
      tries++;
      let onIt = 0, up = false, touched = false, high = -Infinity;
      climbRun(sim, p, () => gene.yaw, () => gene.plan, new Map(), () => {
        const { x, y, z } = p.pos;
        const mode = p.motor.mode;
        const held = mode === 'ledgeHang' || mode === 'mantle';
        const feet = p.motor.grounded && p.body.groundSolid?.id === 9001 && Math.abs(y - h) < 0.06;
        if (held || feet) touched = true;
        // (a hang and a pull-up move him by the edge's height, not by his flight's)
        if (!held && z < 0 && z > -1) high = Math.max(high, y);
        onIt = feet && x >= -40 && x <= 40 && z >= 0 && z <= 3 ? onIt + 1 : 0;
        up = onIt >= 4;
        return up;
      }, 1);
      if (w.bad()) {
        thrown++;
        continue;
      }
      if (c.steps) withStep++;
      if (up) stood++;
      else if (touched) hung++;
      highest = Math.max(highest, high);
      if (high === -Infinity) continue;
      if (slot >= 0) {
        if (high > pool[slot].y) pool[slot] = { y: high, gene };
      } else if (pool.length < SLOTS) pool.push({ y: high, gene });
      else {
        const low = pool.reduce((m, v, i) => (v.y < pool[m].y ? i : m), 0);
        if (high > pool[low].y) pool[low] = { y: high, gene };
      }
    }
    const counted = tries - thrown;
    console.log(`LEDGE ${WORLD}, ${KIT}: top ${h}: stood on it ${stood} of ${counted}, hung ${hung}, highest feet beside the wall ${highest === -Infinity ? 'never there' : highest.toFixed(2)} (${withStep} with a real Phase step, ${thrown} thrown out)`);
    return { stood, tries: counted };
  };

  // the control: a top of 2 m, which he must get onto
  const control = measure(2, Math.max(10, SECS / TOPS.length));
  expect(control.stood).toBeGreaterThan(0);
  const rows = TOPS.map((h) => ({ h, ...measure(h, SECS / TOPS.length) }));
  const reached = rows.filter((r) => r.stood > 0).map((r) => r.h);
  console.log(`LEDGE ANSWER ${WORLD}, ${KIT}: highest top he ends up standing on ${reached.length ? Math.max(...reached) : 'none of these'}`);
  // (a height stops at 5 successes, so a list of easy tops needs no 100 tries)
  if (rows.some((r) => r.stood < 5)) expect(rows.reduce((n, r) => n + r.tries, control.tries)).toBeGreaterThan(100);
}, TIMEOUT);
