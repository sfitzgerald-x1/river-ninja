// DO THE TWO CAMP BANDITS CLIMB TO THE WATCHTOWER'S ROOF, on the built level (the user, of the two below: "They should be able to climb up and chase you")?
// high.test.ts shows it on a flat replica; here are the real ground, the crates, the trees and the archer on her floor. Seed 5 has steps of other measures.
// The bars are the Mechanics Lead's, 18 of 20 runs each: the first strike on the roof within 10 s, both up there within 20 s, both home again within 60 s.
// MEASURE=1 (RUNS=20 SEEDS=1,5) npx vitest run <this file>
import { describe, expect, it } from 'vitest';
import type { Actor, HitInfo, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { dist3, distXZ, Rng, type Box3, type Vec3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import type { BanditActor } from '../mechanics/bandit/bandit';
import { inp } from '../mechanics/player/testkit';
import { buildJourney } from '../world/ascent/journey';
import { SAKURA_MAZE as S, SAKURA_MAZE_ON } from '../world/journey/sakuraMaze';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { components } from './registry';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.RUNS ?? 20), SEEDS = (env.SEEDS ?? '1,5').split(',').map(Number);
/** 18 of 20, whatever RUNS is */
const NEED = Math.ceil(0.9 * RUNS - 1e-9);
const BAR = { strike: 10, both: 20, home: 60, again: 25, left: 10 } as const;
/** s a run goes on past its bar, so that the slowest has a number too */
const LONG = { climb: 30, home: 90, before: 40 } as const;
const ARCHER = S.camps.hollow.ids[2], BANDITS = S.camps.hollow.ids.slice(0, 2), K = S.watch;
/** m: half a bandit's width, and over the archer's floor from where on he is "up there" */
const HALF = 0.35, UP = 1.9;
const EDGES = [{ name: 'west', x: -1, z: 0 }, { name: 'south', x: 0, z: -1 }, { name: 'east', x: 1, z: 0 }, { name: 'north', x: 0, z: 1 }] as const;
/** a hard knockback, m/s: at the 20 m/s² he is braked by it would carry him 4.9 m, farther than any place on the roof is from open air */
const PUSH = 14;

type Held = Actor & { vel: Vec3; health: { hp: number; max: number; invuln: number } };
type Rouse = Actor & { notice(c: unknown, at: Vec3, why: string): void };
/** his own notes on his way, private in bandit.ts, read for the report only */
interface Peek { way: { i: number; path: readonly unknown[]; stuck: number; queued?: number } | null; wayRefused: object | null; home: { stage: string; none: boolean } | null }

const show = (q: Vec3) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`;
const secs = (t: number) => (Number.isFinite(t) ? `${t.toFixed(1)} s` : 'never');
const most = (v: readonly number[]) => v.reduce((a, b) => Math.max(a, b), 0), sum = (v: readonly number[]) => v.reduce((a, b) => a + b, 0);
const median = (v: readonly number[]) => { const s = [...v].sort((a, b) => a - b), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };
const within = (v: readonly number[], bar: number) => v.filter((t) => t <= bar + 1e-6).length;
const times = (v: readonly number[], bar: number) => `median ${secs(median(v))}, slowest ${secs(most(v))}, within ${bar} s in ${within(v, bar)} of ${v.length}`;
const over = (b: Box3, q: Vec3, m = 0) => q.x >= b.min.x - m && q.x <= b.max.x + m && q.z >= b.min.z - m && q.z <= b.max.z + m;
const stateOf = (m: BanditActor) => {
  const d = m.debug(), { way, wayRefused, home } = m as unknown as Peek;
  return `${m.alive() ? d.awareness : 'dead'}, ${d.action}${d.seated ? ', seated' : ''}${d.holding ? ', holds at range' : ''}`
    + `${way ? `, on his way at point ${way.i + 1} of ${way.path.length}, no headway for ${way.stuck.toFixed(1)} s, queued ${(way.queued ?? 0).toFixed(1)} s` : ''}`
    + `${wayRefused ? ', has given the way up' : ''}${home ? `, going home: ${home.stage}${home.none ? ', no way found' : ''}` : ''}`;
};
const report = (m: BanditActor) => `${m.id} at ${show(m.pos)} [${stateOf(m)}]`;

/** the level of one seed and the tower on it */
function build(seed: number) {
  const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on];
  let level: Level;
  try {
    SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = true;
    level = buildJourney(seed);
  } finally { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on] = was; }
  const tagged = (tag: string) => level.solids.filter((s) => s.tag === tag).map((s) => s.box), physics = new PhysicsWorld(level);
  const roof = tagged('camp-watch-roof')[0], floorY = tagged('camp-watch-floor')[0].max.y, steps = tagged('camp-watch-steps');
  const mid: Vec3 = { x: (roof.min.x + roof.max.x) / 2, y: roof.max.y + 0.01, z: (roof.min.z + roof.max.z) / 2 };
  const turn = steps.filter((b) => b.max.y >= floorY + UP), treads = [...tagged('camp-watch-stair'), ...steps.filter((b) => b.max.y < floorY + UP)];
  const ground = (x: number, z: number): Vec3 => ({ x, y: physics.terrainHeight(x, z), z });
  /** room for a body at `q`, as sakuraTower.test.ts asks */
  const free = (q: Vec3, r = 0.5) => physics.isFree({ min: { x: q.x - r, y: q.y + 0.4, z: q.z - r }, max: { x: q.x + r, y: q.y + 2, z: q.z + r } });
  const onRoof = (m: Actor) => over(roof, m.pos) && Math.abs(m.pos.y - roof.max.y) <= 0.3;
  const onTurn = (m: Actor) => m.pos.y >= floorY + UP && m.pos.y < roof.max.y + 0.3 && turn.some((b) => over(b, m.pos, HALF));
  /** (on his feet: the top of a hop on the last tread is not up there) */
  const up = (m: Actor) => !!m.view().grounded && (onRoof(m) || onTurn(m));
  /** (his feet rest on the highest tread under any part of him, so his middle may be over the next one) */
  const onTread = (m: Actor) => treads.some((b) => over(b, m.pos, HALF) && Math.abs(m.pos.y - b.max.y) < 0.1);
  const post = (id: number) => level.spawns.enemies.find((e) => e.id === id)!.pos;
  return { seed, level, physics, roof, floorY, mid, ground, free, onRoof, onTurn, up, onTread, post };
}
type Tower = ReturnType<typeof build>;
// (built when the first row wants it: the body of a skipped `describe` is run as well, and the ordinary check should not pay for two levels)
const built = new Map<number, Tower>();
const towerOf = (seed: number): Tower => { let t = built.get(seed); if (!t) built.set(seed, (t = build(seed))); return t; };

/** One run: the player held on the roof, `who` set down on the open ground of the clearing and roused, the archer with them where
 *  `archer` says so. The same run number has the same dice in every row, so rows 1 and 2 differ by the archer alone */
function scene(T: Tower, who: readonly number[], n: number, archer = false) {
  const rng = new Rng(6001 + n), sim = new Sim(T.level), at: Vec3 = { x: T.mid.x + rng.range(-0.8, 0.8), y: T.mid.y, z: T.mid.z + rng.range(-0.8, 0.8) }, hits: { id: number; t: number }[] = [];
  const p = components.createPlayer(sim, { ...T.level, spawns: { ...T.level.spawns, player: at, playerYaw: 0 } }) as unknown as Held;
  components.spawnSome(sim, T.level, T.level.spawns.enemies.filter((e) => who.includes(e.id) || (archer && e.id === ARCHER)));
  sim.events.on('hit', (e) => { if (e.targetId === p.id && who.includes(e.attackerId)) hits.push({ id: e.attackerId, t: sim.time }); });
  const men = who.map((id) => sim.actors.find((a) => a.id === id) as BanditActor);
  /** (he can be hit, and is healed every step: nobody strikes at a man he cannot hurt) */
  const step = (q: Vec3 = at) => {
    Object.assign(p.pos, q);
    Object.assign(p.vel, { x: 0, y: 0, z: 0 });
    p.health.hp = p.health.max;
    p.health.invuln = 0;
    sim.step(emptyInput(), FIXED_DT);
  };
  step();
  const [cx, cz] = S.clearings.hollow, taken: Vec3[] = [];
  for (const m of men) {
    let set = false;
    for (let tries = 0; tries < 400 && !set; tries++) {
      const a = rng.range(0, Math.PI * 2), r = rng.range(1, 7), q = T.ground(cx + Math.sin(a) * r, cz + Math.cos(a) * r);
      if (!T.free(q) || taken.some((o) => distXZ(o, q) < 1.2)) continue;
      Object.assign(m.pos, q);
      taken.push(q);
      set = true;
    }
    if (!set) throw new Error(`seed ${T.seed}, run ${n}: no free place in the clearing for ${m.id}`);
  }
  const from = men.map((m) => `${m.id} ${show(m.pos)}`).join(', ');
  for (const a of sim.actors) if (a !== p) (a as Rouse).notice(sim.context(emptyInput(), FIXED_DT), { ...at }, 'group');
  return { rng, sim, p, at, men, hits, step, from, t0: sim.time };
}
type Scene = ReturnType<typeof scene>;

/** Until the first strike and, of two, until both are up there in the same step; `limit` s at most. Infinity: not at all */
function climb(T: Tower, s: Scene, limit: number, each: () => void = () => {}) {
  let first = Infinity, both = Infinity;
  for (let i = 1; i <= Math.round(limit / FIXED_DT) && (first === Infinity || (s.men.length > 1 && both === Infinity)); i++) {
    s.step();
    each();
    if (first === Infinity && s.hits.length) first = i * FIXED_DT;
    if (both === Infinity && s.men.every(T.up)) both = i * FIXED_DT;
  }
  return { first, both };
}

/** Seconds each man has stood still on the stairs beside another enemy, asked after every step: under 0.2 m in the last second, the other within 1.2 m.
 *  It counts from the end of that first second on. Whoever waits on the place to turn is up there, and is not counted */
function stillness(T: Tower, s: Scene) {
  const past = s.men.map((): Vec3[] => []), stood = s.men.map(() => 0), byHer = s.men.map(() => 0), span = Math.round(1 / FIXED_DT);
  const each = () => s.men.forEach((m, k) => {
    past[k].push({ ...m.pos });
    if (past[k].length <= span) return;
    const then = past[k].shift()!;
    if (dist3(then, m.pos) >= 0.2 || !T.onTread(m)) return;
    const near = s.sim.actors.filter((a) => a !== m && a !== s.p && a.alive() && dist3(a.pos, m.pos) <= 1.2);
    if (near.length) stood[k] += FIXED_DT;
    if (near.some((a) => a.id === ARCHER)) byHer[k] += FIXED_DT;
  });
  return { stood, byHer, each };
}

/** A place where nobody of the camp sees him: the first clearing of the maze 45 m or more from the roof and from both posts, with no line of sight to any of them */
function farPlace(T: Tower) {
  const eyes = [T.mid, ...BANDITS.map(T.post)].map((q): Vec3 => ({ x: q.x, y: q.y + 1.55, z: q.z }));
  for (const name of ['half', 'camp1', 'court', 'yard', 'rocks']) {
    const [x, z] = S.clearings[name], at = T.ground(x, z), chest = { ...at, y: at.y + 1.2 }, off = Math.min(...eyes.map((e) => distXZ(e, at)));
    if (off >= 45 && T.free(at) && !eyes.some((e) => T.physics.lineOfSight(e, chest))) return { at, name, off };
  }
  throw new Error(`seed ${T.seed}: no clearing is far enough off and out of sight`);
}

describe.runIf(env.MEASURE === '1')("the sakura maze: the two bandits up to the watchtower's roof", () => {
  for (const seed of SEEDS) {
    const tag = `CLIMB seed ${seed}`;
    /** rows 1 and 2: the summary line, the runs out of time, and what missed its bar */
    const row = (name: string, who: readonly number[], archer: boolean) => {
      const T = towerOf(seed), two = who.length > 1, bad: string[] = [], late: string[] = [];
      const r = Array.from({ length: RUNS }, (_, n) => {
        const s = scene(T, who, n, archer), still = stillness(T, s), c = climb(T, s, LONG.climb, still.each);
        if (c.first > BAR.strike || (two && c.both > BAR.both)) {
          late.push(`${tag} ${name}, run ${n}: first strike ${secs(c.first)}${two ? `, both up ${secs(c.both)}` : ''} | from ${s.from} | the player at ${show(s.at)}`
            + ` | after ${secs(s.sim.time - s.t0)} ${s.men.map(report).join('; ')}`);
        }
        return { ...c, stood: still.stood, byHer: still.byHer };
      });
      const first = r.map((q) => q.first), both = r.map((q) => q.both);
      const waits = (id: number, k: number) => {
        const stood = r.map((q) => q.stood[k]);
        return `${id} ${sum(stood).toFixed(1)} s in all, ${most(stood).toFixed(1)} s at most in a run, ${sum(r.map((q) => q.byHer[k])).toFixed(1)} s of it by the archer`;
      };
      console.log(`${tag} ${name} | first strike on the roof: ${times(first, BAR.strike)}${two ? ` | both up there: ${times(both, BAR.both)}` : ''}`
        + (archer ? ` | stood still on the stairs beside another: ${who.map(waits).join('; ')}` : ''));
      for (const l of late) console.log(l);
      if (!first.some(Number.isFinite)) bad.push('nobody struck him in any run, so this shows nothing');
      if (within(first, BAR.strike) < NEED) bad.push(`the first strike within ${BAR.strike} s in ${within(first, BAR.strike)} of ${RUNS}, wanted ${NEED}`);
      if (two && within(both, BAR.both) < NEED) bad.push(`both up there within ${BAR.both} s in ${within(both, BAR.both)} of ${RUNS}, wanted ${NEED}`);
      expect(bad).toEqual([]);
    };

    for (const who of [[BANDITS[0]], [BANDITS[1]], BANDITS]) {
      const name = `${who.join(' and ')} without the archer`;
      it(`seed ${seed}, 1: ${name}`, () => row(`1, ${name}`, who, false), 1_800_000);
    }

    it(`seed ${seed}, 2: both, past the archer on her floor`, () => row(`2, ${BANDITS.join(' and ')} with the archer`, BANDITS, true), 1_800_000);

    it(`seed ${seed}, 3: home again from up there`, () => {
      const T = towerOf(seed), far = farPlace(T), home: number[] = [], bad: string[] = [], out: string[] = [];
      let ups = 0;
      for (let n = 0; n < RUNS; n++) {
        const s = scene(T, BANDITS, n), back = s.men.map(() => Infinity);
        let up = false;
        for (let t = 0; t < BAR.both && !up; t += FIXED_DT) { s.step(); up = s.men.every(T.up); }
        if (up) ups++;
        const left = s.men.map((m) => show(m.pos)).join(' ');
        for (let i = 1; i <= Math.round(LONG.home / FIXED_DT) && back.includes(Infinity); i++) {
          s.step(far.at);
          s.men.forEach((m, k) => {
            const q = T.post(m.id);
            if (back[k] === Infinity && distXZ(m.pos, q) <= 1.5 && Math.abs(m.pos.y - q.y) <= 1.5) back[k] = i * FIXED_DT;
          });
        }
        const all = most(back), stuck = s.men.filter((m) => T.up(m) || T.onTread(m));
        home.push(all);
        if (stuck.length) bad.push(`run ${n}: at the end on the tower: ${stuck.map(report).join('; ')}`);
        if (all > BAR.home || stuck.length) {
          out.push(`${tag} 3, run ${n}: home ${s.men.map((m, k) => `${m.id} ${secs(back[k])}`).join(', ')} | from ${s.from}, ${up ? 'both up' : 'NOT both up'}, left at ${left}`
            + ` | at the end ${s.men.map(report).join('; ')}`);
        }
      }
      console.log(`${tag} 3, home again | both were up there within ${BAR.both} s in ${ups} of ${RUNS}`
        + ` | the player taken to the clearing '${far.name}' ${show(far.at)}, ${far.off.toFixed(0)} m off and out of sight | both home: ${times(home, BAR.home)}`);
      for (const l of out) console.log(l);
      if (!ups) bad.push('they were never both up there, so this shows nothing');
      if (within(home, BAR.home) < NEED) bad.push(`both home within ${BAR.home} s in ${within(home, BAR.home)} of ${RUNS}, wanted ${NEED}`);
      expect(bad).toEqual([]);
    }, 1_800_000);

    // A HIT MAY NOT GET HIM OFF AT ALL: his footing rule (`supportedAt`, BANDIT_AI.maxDrop) stops a push at the rim of any drop over 1.5 m. The summary says how often the hit alone
    // did it. Where it did not, he is set down in the open air beside that edge a second later, so that the question of this row, how he fares down there, is still answered
    it(`seed ${seed}, 4: knocked off the roof, and up again`, () => {
      const T = towerOf(seed), bad: string[] = [], out: string[] = [], again: number[] = [], stays: number[] = [], landings = new Map<string, number>();
      let byHit = 0, byHand = 0, free = 0;
      /** open air beside this edge of the roof: room for him at the roof's height, and a fall under him */
      const beside = (e: (typeof EDGES)[number]): Vec3 => {
        for (let off = 0.6; off < 3; off += 0.3) for (const along of [0, 0.5, -0.5, 1, -1]) {
          const x = e.x ? (e.x < 0 ? T.roof.min.x - off : T.roof.max.x + off) : T.mid.x + along, z = e.z ? (e.z < 0 ? T.roof.min.z - off : T.roof.max.z + off) : T.mid.z + along, q: Vec3 = { x, y: T.mid.y, z };
          const room: Box3 = { min: { x: x - HALF, y: q.y, z: z - HALF }, max: { x: x + HALF, y: q.y + 1.7, z: z + HALF } };
          if (T.mid.y - T.physics.groundHeight(x, z, T.mid.y).y > 1.5 && T.physics.isFree(room)) return q;
        }
        throw new Error(`seed ${seed}: no open air beside the roof's ${e.name} edge`);
      };
      for (let n = 0; n < RUNS; n++) {
        const s = scene(T, BANDITS, n), e = EDGES[n % EDGES.length], ready = () => s.men.every(T.up) && s.men.some(T.onRoof);
        for (let t = 0; t < LONG.before && !ready(); t += FIXED_DT) s.step();
        if (!ready()) {
          out.push(`${tag} 4, run ${n}: never both up there with one on the roof itself, nobody thrown | from ${s.from}`
            + ` | after ${LONG.before} s ${s.men.map(report).join('; ')}`);
          continue;
        }
        // (the one and the other by turns, if he stands on the roof itself)
        const turn = s.men[n % s.men.length], man = T.onRoof(turn) ? turn : s.men.find(T.onRoof)!, stood = show(man.pos);
        // (the player's charge attack is of the kind 'spin'; there is no kind 'charge')
        const hit: HitInfo = { attackerId: s.p.id, kind: 'spin', damage: 1, knockback: { x: e.x * PUSH, y: 3, z: e.z * PUSH }, pos: { ...man.pos, y: man.pos.y + 1.1 }, heavy: true };
        const took = man.receiveHit(hit, s.sim.context(emptyInput(), FIXED_DT)).applied, off = () => man.pos.y < T.floorY + UP - 0.4;
        for (let t = 0; t < 1 && !off(); t += FIXED_DT) s.step();
        const thrown = off(), rim = show(man.pos);
        if (thrown) byHit++;
        else {
          byHand++;
          Object.assign(man.pos, beside(e));
          Object.assign(man.vel, { x: 0, y: 0, z: 0 });
        }
        // (the fall itself may cost him nothing, the Mechanics Lead: his health at the rim, and when he has come down)
        const t1 = s.sim.time, whole = man.hp();
        let land: Vec3 | null = null, up = Infinity, struck = Infinity, anchor: Vec3 = { ...man.pos }, since = t1, stay = 0, where = anchor;
        while (s.sim.time - t1 < BAR.again && struck === Infinity) {
          const before = s.hits.length;
          s.step();
          const now = s.sim.time, his = s.hits.slice(before).some((h) => h.id === man.id);
          if (!land) {
            if (!man.view().grounded || !off()) continue;
            land = { ...man.pos };
            if (man.hp() < whole - 1e-6) bad.push(`run ${n}: the fall cost him ${(whole - man.hp()).toFixed(0)} health, landed at ${show(land)}`);
            else free++;
            const under = `${T.physics.groundHeight(land.x, land.z, land.y + 0.1).solid?.tag ?? 'the ground'}`, key = `${e.name}: ${under}`;
            landings.set(key, (landings.get(key) ?? 0) + 1);
          }
          if (up === Infinity && T.up(man)) up = now - t1;
          if (his) struck = now - t1;
          // (left at a place: within a metre of it all the while, neither up there nor striking)
          if (dist3(anchor, man.pos) > 1 || T.up(man) || his) { anchor = { ...man.pos }; since = now; }
          if (now - since > stay) { stay = now - since; where = anchor; }
        }
        again.push(struck);
        stays.push(stay);
        const how = thrown ? 'by the hit' : `by hand (the hit ${took ? 'landed and' : 'was refused and'} left him at ${rim})`;
        const line = `run ${n}: ${man.id} from ${stood} over the ${e.name} edge ${how}, landed ${land ? `at ${show(land)}` : 'nowhere'}`
          + `, up again ${secs(up)}, struck ${secs(struck)}, longest at one place ${stay.toFixed(1)} s at ${show(where)}`;
        if (stay >= BAR.left - 1e-6) bad.push(line);
        if (!land) bad.push(`run ${n}: he never came down, so this run shows nothing`);
        if (struck === Infinity || stay >= BAR.left - 1e-6) out.push(`${tag} 4, ${line} | from ${s.from} | at the end ${s.men.map(report).join('; ')}`);
      }
      console.log(`${tag} 4, knocked off | off the roof by the hit alone ${byHit}, set over the edge by hand after the hit did not do it ${byHand}`
        + `, not tried ${RUNS - byHit - byHand} of ${RUNS} | the fall cost nothing in ${free} | landed ${[...landings].map(([k, v]) => `${k} ${v}`).join(', ') || 'nowhere'}`
        + ` | up again and struck: ${again.length ? times(again, BAR.again) : 'nobody'} | longest at one place down there ${most(stays).toFixed(1)} s`);
      for (const l of out) console.log(l);
      if (!again.some(Number.isFinite)) bad.push('nobody thrown off struck him again in any run, so this shows nothing');
      if (again.length < NEED) bad.push(`only ${again.length} of ${RUNS} runs had somebody to throw off, wanted ${NEED}`);
      expect(bad).toEqual([]);
    }, 1_800_000);

    // (as it is played, the bandit coder: he meets them on the archer's floor, and when both have come to him there he goes on up to the roof: along the landing, the second flight and the place to turn, at a run and before their eyes, held to that line)
    it(`seed ${seed}, 6: from the archer's floor on to the roof, both after him`, () => {
      const T = towerOf(seed), floor: Vec3 = { ...T.mid, y: T.floorY + 0.01 }, first: number[] = [], both: number[] = [], ways: number[] = [], out: string[] = [], bad: string[] = [];
      let met = 0;
      for (let n = 0; n < RUNS; n++) {
        const s = scene(T, BANDITS, n);
        let came = false;
        // (come to him: struck by one of them on her floor, and the other on the stair or the floor too)
        for (let t = 0; t < LONG.before && !came; t += FIXED_DT) { s.step(floor); came = s.hits.length > 0 && s.men.every((m) => m.pos.y > T.floorY - 1.5); }
        if (came) met++;
        const left = s.men.map((m) => show(m.pos)).join(' '), side = (T.roof.max.z + K.steps.z1) / 2;
        const line: [number, number][] = [[floor.x, floor.z], [59.2, floor.z], [59, side], [62.9, side], [63.2, -67.4], [s.at.x, s.at.z]];
        let y = floor.y, onWay = 0;
        for (let k = 1; k < line.length; k++) {
          const [ax, az] = line[k - 1], [bx, bz] = line[k], steps = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / (8.5 * FIXED_DT)));
          for (let i = 1; i <= steps; i++) {
            const x = ax + ((bx - ax) * i) / steps, z = az + ((bz - az) * i) / steps;
            y = T.physics.groundHeight(x, z, y + 0.45).y + 0.01;
            s.step({ x, y, z });
            onWay++;
          }
        }
        if (Math.abs(y - T.mid.y) > 0.05) throw new Error(`seed ${seed}, run ${n}: his way up ends at y ${y.toFixed(2)}, the roof is at ${T.mid.y.toFixed(2)}`);
        ways.push(onWay * FIXED_DT);
        s.hits.length = 0;
        const c = climb(T, s, LONG.climb);
        first.push(c.first);
        both.push(c.both);
        if (!came || c.first > BAR.strike || c.both > BAR.both) {
          out.push(`${tag} 6, run ${n}: ${came ? 'both met him on her floor' : 'NOT both came to him on her floor'}, at ${left}; then on the roof first strike ${secs(c.first)}, both up ${secs(c.both)}`
            + ` | from ${s.from} | the player at ${show(s.at)} | after ${LONG.climb} s ${s.men.map(report).join('; ')}`);
        }
      }
      console.log(`${tag} 6, from her floor to the roof | both met him on her floor in ${met} of ${RUNS} | his way up ${median(ways).toFixed(1)} s | from his arrival the first strike on the roof: ${times(first, BAR.strike)} | both up there: ${times(both, BAR.both)}`);
      for (const l of out) console.log(l);
      if (met < NEED) bad.push(`both came to him on her floor in ${met} of ${RUNS}, wanted ${NEED}`);
      if (within(first, BAR.strike) < NEED) bad.push(`first strike within ${BAR.strike} s in ${within(first, BAR.strike)} of ${RUNS}, wanted ${NEED}`);
      if (within(both, BAR.both) < NEED) bad.push(`both up within ${BAR.both} s in ${within(both, BAR.both)} of ${RUNS}, wanted ${NEED}`);
      expect(bad).toEqual([]);
    }, 1_800_000);

    // (a report without a bar; it fails only if nobody ever struck him, on the way or on the roof)
    it(`seed ${seed}, 5: he walks up himself, both after him`, () => {
      const T = towerOf(seed), side = (T.roof.max.z + K.steps.z1) / 2, way: [number, number][] = [[59.2, T.mid.z], [59, side], [62.9, side], [63.2, -67.4], [T.mid.x, -67.4]];
      const took: number[] = [], hearts: number[] = [], onTop: number[] = [], out: string[] = [];
      let early = 0, died = 0, blows = 0;
      for (let n = 0; n < RUNS; n++) {
        const rng = new Rng(6501 + n), sim = new Sim(T.level);
        let from: Vec3 | null = null;
        // (on the open ground before the stair, a metre from its foot or so)
        for (let tries = 0; tries < 200 && !from; tries++) {
          const q = T.ground(K.stair.x0 - 1 + rng.range(-0.6, 0.3), T.mid.z + rng.range(-1, 1));
          if (T.free(q, 0.4)) from = q;
        }
        if (!from) throw new Error(`seed ${seed}, run ${n}: no free place before the stair`);
        const p = components.createPlayer(sim, { ...T.level, spawns: { ...T.level.spawns, player: from, playerYaw: Math.PI / 2 } });
        components.spawnSome(sim, T.level, T.level.spawns.enemies.filter((e) => BANDITS.includes(e.id)));
        const men = BANDITS.map((id) => sim.actors.find((a) => a.id === id) as BanditActor);
        let lost = 0, struckAt = Infinity, k = 0, roused = false, arrived = Infinity;
        sim.events.on('playerDamaged', (e) => { lost += e.amount; });
        sim.events.on('hit', (e) => {
          if (e.targetId !== p.id || !BANDITS.includes(e.attackerId)) return;
          blows++;
          if (sim.time >= arrived) struckAt = Math.min(struckAt, sim.time);
        });
        while (sim.time < 25 && arrived === Infinity && p.alive()) {
          sim.step(inp({ yaw: Math.atan2(way[k][0] - p.pos.x, way[k][1] - p.pos.z), down: ['forward'] }), FIXED_DT);
          if (!roused && p.pos.x >= K.stair.x0) {
            roused = true;
            if (men.some((m) => m.awareness() === 'alert')) early++;
            for (const m of men) m.notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'group');
          }
          if (k < way.length - 1 && Math.hypot(way[k][0] - p.pos.x, way[k][1] - p.pos.z) < 0.3) k++;
          // (the roof itself, wherever on it a blow has shoved him)
          if (k === way.length - 1 && T.onRoof(p)) arrived = sim.time;
        }
        const onWay = lost, stop = show(p.pos);
        // (then he stands there, no longer healed or held, until somebody strikes him)
        while (arrived < Infinity && sim.time < arrived + 25 && struckAt === Infinity && p.alive()) sim.step(emptyInput(), FIXED_DT);
        if (!p.alive()) died++;
        took.push(arrived);
        hearts.push(onWay);
        if (arrived < Infinity) onTop.push(struckAt - arrived);
        const fate = arrived === Infinity ? `not up, at ${stop} on his way to (${way[k].join(', ')})` : `up after ${secs(arrived)}, never struck there, now at ${show(p.pos)}`;
        if (arrived === Infinity || struckAt === Infinity) {
          out.push(`${tag} 5, run ${n}: from ${show(from)}, ${fate}, ${onWay} hearts lost on the way${p.alive() ? '' : ', dead'}`
            + ` | ${men.map(report).join('; ')}`);
        }
      }
      console.log(`${tag} 5, he walks up himself | up in ${took.filter(Number.isFinite).length} of ${RUNS}, median ${secs(median(took))}, slowest ${secs(most(took))}`
        + ` | hearts lost on the way ${sum(hearts)} in all, ${most(hearts)} at most, none in ${hearts.filter((h) => !h).length} runs, died ${died}`
        + ` | first strike on the roof, from his arrival: ${onTop.length ? `median ${secs(median(onTop))}, slowest ${secs(most(onTop))}` : 'he was never there'}`
        + ` | they had seen him before the first tread in ${early}`);
      for (const l of out) console.log(l);
      expect(blows, 'nobody struck him at all, so this shows nothing').toBeGreaterThan(0);
    }, 1_800_000);
  }
});
