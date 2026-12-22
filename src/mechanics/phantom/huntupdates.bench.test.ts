// ENEMIES UPDATING AT ONCE in the hunters' forest (the forest owner's question: does `rn/enemies-corpses` have to be in?):
// the journey's BUILT level, seed 1, its WHOLE roster through the game's own factories and gates (src/game/main.ts), the Sim
// with `activation` ON as the game runs it, the real player, the game's chase camera. On EVERY step the enemies whose
// `update` the Sim called are counted and named: living hunters, hunter corpses, other living, other corpses.
//   WALK   — S0 → X2 by the lit way (333 m) at a walk; rolls on 4 tells in 5; never fights.
//   SPRINT — S0 → X2 straight (117 m) at a sprint; never dodges.
//   KILL   — WALK's way, rolls on 4 tells in 5, and cuts every hunter that stands after its cut (it steps in to it).
// THE ROSTER's STATE (P_STATE):
//   beaten — the forts south of the forest skipped as the game's own debug start skips them (boss, its group, its garrison);
//            every enemy on the road outside them still alive.
//   killed — those forts' bosses gone, and every OTHER enemy south of the forest killed before he enters (a player who
//            kills everything): its corpses are in the sim, as in one sitting of the game. NOT WORKING YET: three armoured
//            heavies (#112, #126, #127 on seed 1) survive the bench's one kind of hit, and the row fails saying so.
//   fresh  — nobody dead, no fort beaten (a debug start straight into the forest).
// HIS PIPS: P_HP (default 400: he cannot die, so every crossing is a whole one — the count, not the fight, is measured).
// A run that neither arrives nor dies FAILS; so does one whose camera leaves him (CAM_GUARD).
// WHAT THEY COST (P_TIME=1, instead of the rows): the KILL run again (roster `beaten`), the Sim's step timed by the wall clock
// on every step, in bands by how many hunters lie dead. Run 1 is a warm-up, thrown away (the engine compiles as it goes);
// the next P_N are timed with nothing timed inside them; one more times every `update` apart: a dead hunter's own cost.
// Node under vitest on whatever load the machine has (printed): a comparison between bands, not the browser's frame time.
// Run: HUNT_UPDATES=1 [P_N=3] [P_BOT=walk,sprint,kill] [P_STATE=beaten,fresh] [P_HP=400] npx vitest run --maxWorkers=1 src/mechanics/phantom/huntupdates.bench.test.ts
import { describe, expect, it } from 'vitest';
import type { Action, Actor, EnemySpawn, Level, SimContext } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { ThirdPersonCamera } from '../../core/camera';
import { GateController } from '../../core/gates';
import { scriptedInput } from '../../core/input';
import { Rng, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { buildJourney } from '../../world';
import { forestGraph } from '../../world/journey/forestGraph';
import { createArcher } from '../archer';
import { createBandit, createBanditKing } from '../bandit';
import { createShogun, createShogunMaster } from '../boss';
import { createCombatKit } from '../combat';
import { createDragonEmpress } from '../empress';
import { createNinja, prepareNav } from '../enemies';
import { createHeavy } from '../heavy';
import { createPlayer } from '../player';
import { createHollowRonin } from '../ronin';
import { deliverHit, makeHit } from '../shared/damage';
import { byClass, spawnEnemies, type EnemyFactory } from '../shared/enemy';
import { NINJA } from '../shared/tuning';
import { existingHuntController } from './huntController';
import { HUNT_STAND, HUNT_WAVES } from './hunt';
import { createPhantom } from './index';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const env = ((globalThis as B).process?.env ?? {}) as Record<string, string | undefined>;
const RUN = env.HUNT_UPDATES === '1';
const N = Number(env.P_N ?? 3);
const HP = Number(env.P_HP ?? 400);
const LIMIT_ENEMIES = 40;
const CAM_GUARD = 9;
type Bot = 'walk' | 'sprint' | 'kill';
type State = 'beaten' | 'killed' | 'fresh';
// (P_TIME) the heap in use, read just before and just after the Sim's step, outside its timing
const v8 = env.P_TIME === '1' ? (globalThis as B).process.getBuiltinModule('v8') : null;
const heap = (): number => (v8 ? v8.getHeapStatistics().used_heap_size : 0);
const isHunterSpawn = (e: EnemySpawn) => (e.ambush as B)?.hunt !== undefined;

let LEVEL: Level | null = null;
const base = () => (LEVEL ??= buildJourney(1) as Level);

function litWay(L: Level): Vec3[] {
  const G = forestGraph(L);
  const node = (id: string) => G.nodes.find((n) => n.id === id)!.pos;
  const main = G.edges.filter((e) => e.main);
  const order = ['S0'];
  while (order[order.length - 1] !== 'X1') {
    const cur = order[order.length - 1];
    const e = main.find((q) => (q.from === cur && !order.includes(q.to)) || (q.to === cur && !order.includes(q.from)));
    if (!e) break;
    order.push(e.from === cur ? e.to : e.from);
  }
  order.splice(order.indexOf('X1'), 1, 'X2');
  const pts: Vec3[] = [];
  for (let i = 0; i + 1 < order.length; i++) {
    const a = order[i], b = order[i + 1];
    const e = G.edges.find((q) => (q.from === a && q.to === b) || (q.from === b && q.to === a));
    const line = e?.path ? (L.paths ?? []).find((q) => q.id === e.path)?.points : null;
    if (!line) {
      pts.push(node(a), node(b));
      continue;
    }
    const q = [...line], na = node(a);
    if (Math.hypot(q[0].x - na.x, q[0].z - na.z) > Math.hypot(q[q.length - 1].x - na.x, q[q.length - 1].z - na.z)) q.reverse();
    pts.push(...q);
  }
  return pts;
}

interface Peak {
  total: number;
  hunters: number;
  hunterCorpses: number;
  others: number;
  otherCorpses: number;
  thin: number;
  at: Vec3;
  t: number;
  who: string;
}
interface Out {
  peak: Peak;
  peakLiving: Peak;
  arrived: boolean;
  died: boolean;
  t: number;
  killed: number;
  startCorpsesUpdating: number;
  over: number;
  steps: number;
  camMax: number;
  keeper: boolean;
  times: { ms: number; bytes: number; dead: number; corpses: number; total: number }[];
  /** (timed apart) ms and count of the updates of dead hunters, living hunters, everyone else; and of dead hunters' canSleep */
  cost: Record<'corpse' | 'hunter' | 'other' | 'corpseAsk', { ms: number; n: number }>;
}

function run(bot: Bot, state: State, seed: number, timeEach = false): Out {
  const L0 = base();
  const G = forestGraph(L0);
  const S0 = G.nodes.find((n) => n.id === 'S0')!.pos, X2 = G.nodes.find((n) => n.id === 'X2')!.pos;
  const forestSouth = Math.min(...L0.hunts![0].bounds.map((q) => q.z));
  // the forts he has beaten on his way here: every fort whose court lies south of the forest
  const behind = L0.forts.filter((f) => (f.courtyard.min.z + f.courtyard.max.z) / 2 < forestSouth);
  const inGarrison = (e: EnemySpawn) =>
    behind.some((f) => {
      if (e.id === f.bossSpawnId) return true;
      const boss = L0.spawns.enemies.find((b) => b.id === f.bossSpawnId);
      if (boss && e.groupId === boss.groupId) return true;
      const b = f.bounds;
      return e.pos.x >= b.min.x && e.pos.x <= b.max.x && e.pos.z >= b.min.z && e.pos.z <= b.max.z && e.pos.y >= b.min.y - 1 && e.pos.y <= b.max.y + 1;
    });
  const bossIds = new Set(behind.map((f) => f.bossSpawnId));
  const enemies = L0.spawns.enemies.filter((e) => (state === 'fresh' ? true : state === 'beaten' ? !inGarrison(e) : !bossIds.has(e.id))).map((e) => ({ ...e }));
  const forts = L0.forts.map((f) => (state !== 'fresh' && behind.includes(f) ? { ...f, seal: undefined } : f));
  const dx = (seed - 10.5) * 0.12; // (the forest bench's own start offsets: by the run's index only)
  const level = { ...L0, forts, spawns: { ...L0.spawns, enemies } } as Level;
  const sim = new Sim(level, { activation: true });
  const gy = sim.physics.groundHeight(S0.x + dx, S0.z, 120).y;
  const start = { x: S0.x + dx, y: gy + 0.05, z: S0.z };
  const gates = new GateController(sim, { swing: true });
  const kit = createCombatKit();
  const p = createPlayer({ spawn: state === 'killed' ? L0.spawns.player : start, yaw: 0, combat: kit.combat, autoRespawn: false }) as B;
  sim.add(p);
  p.bindEvents?.(sim.events);
  p.health.max = p.health.hp = HP;
  const byBoss: EnemyFactory = (s, l, d) => (({ shogun: createShogunMaster, hollowRonin: createHollowRonin, banditKing: createBanditKing, dragonEmpress: createDragonEmpress }) as B)[s.boss ?? '']?.(s, l, d) ?? createShogun(s, l, d);
  const all = spawnEnemies(level, { ninja: byClass({ blade: createNinja, archer: createArcher, heavy: createHeavy, phantom: createPhantom, bandit: createBandit }), shogun: byBoss }, { shuriken: kit.shuriken }, (a) => sim.add(a)) as unknown as (Actor & B)[];
  prepareNav(sim.physics);
  expect(all.length).toBe(enemies.length);
  const spawnOf = new Map(enemies.map((e) => [e.id, e]));
  const hunters = all.filter((a) => isHunterSpawn(spawnOf.get(a.id)!));
  const hunterSet = new Set(hunters);
  // THE COUNT: every `update` the Sim makes, whoever it is
  // (two arrays reused step after step: the bench allocates nothing inside the Sim's step)
  const updA: B[] = [], updThin: boolean[] = [];
  let nUpd = 0;
  const updated = () => updA.slice(0, nUpd).map((a, i) => ({ a, thin: updThin[i] }));
  const wrap = (a: B) => {
    const u = a.update.bind(a);
    a.update = (c: SimContext) => {
      updA[nUpd] = a;
      updThin[nUpd++] = c.dt > FIXED_DT * 1.5;
      if (!timeEach) return u(c);
      const k = o.cost[hunterSet.has(a) ? (dead(a) ? 'corpse' : 'hunter') : 'other'], t = performance.now();
      u(c);
      k.ms += performance.now() - t;
      k.n++;
    };
    if (timeEach && hunterSet.has(a) && a.canSleep) {
      const ask = a.canSleep.bind(a);
      a.canSleep = (c: SimContext) => {
        if (!dead(a)) return ask(c);
        const t = performance.now(), v = ask(c);
        o.cost.corpseAsk.ms += performance.now() - t;
        o.cost.corpseAsk.n++;
        return v;
      };
    }
  };
  const dead = (a: B) => (typeof a.isDead === 'function' ? a.isDead() : a.hp() <= 0);
  const zero = () => ({ ms: 0, n: 0 });
  const o: Out = { peak: null as B, peakLiving: null as B, arrived: false, died: false, t: 0, killed: 0, startCorpsesUpdating: 0, over: 0, steps: 0, camMax: 0, keeper: false, times: [], cost: { corpse: zero(), hunter: zero(), other: zero(), corpseAsk: zero() } };
  for (const a of all) wrap(a);
  const wrapped = new Set<Actor>(all);
  const cam = new ThirdPersonCamera();
  const rng = new Rng((0xf0e57 + seed * 131) >>> 0);
  const rolls: number[] = [];
  const cutAt = new Map<number, number>();
  const hid = new Set(hunters.map((h) => h.id));
  if (bot !== 'sprint')
    sim.events.on('enemyTelegraph', (e: B) => {
      if (hid.has(e.enemyId) && rng.next() < 0.8) rolls.push(sim.time + e.duration - 0.3 + rng.range(-0.05, 0.05));
    });
  sim.events.on('swipe', (e: B) => hid.has(e.ownerId) && cutAt.set(e.ownerId, sim.time));
  const name = (a: B) => {
    const s = spawnOf.get(a.id);
    return s ? `#${a.id} ${s.boss ?? s.class ?? 'blade'}${dead(a) ? ' DEAD' : ''} (${a.pos.x.toFixed(0)}, ${a.pos.z.toFixed(0)})` : `#${a.id} keeper`;
  };
  let stepMs = 0, stepBytes = 0;
  const step = (inp: ReturnType<typeof scriptedInput>) => {
    nUpd = 0;
    const h0 = heap(), t = performance.now();
    sim.step(inp, FIXED_DT);
    stepMs = performance.now() - t;
    stepBytes = heap() - h0;
    gates.step();
    for (const a of sim.actors) if (a !== p && !wrapped.has(a)) (wrapped.add(a), wrap(a)); // (the hunt's keeper; anything a class spawns)
  };
  const measure = () => {
    const c = { hunters: 0, hunterCorpses: 0, others: 0, otherCorpses: 0, thin: 0 };
    for (const { a, thin } of updated()) {
      if (thin) c.thin++;
      if (!spawnOf.has(a.id)) o.keeper = true;
      if (hunterSet.has(a)) dead(a) ? c.hunterCorpses++ : c.hunters++;
      else if (spawnOf.has(a.id) && dead(a)) c.otherCorpses++;
      else c.others++;
    }
    const total = nUpd;
    if (total >= LIMIT_ENEMIES) o.over++;
    const mk = (): Peak => ({ total, ...c, at: { ...p.pos }, t: sim.time, who: updated().filter((u) => !hunterSet.has(u.a)).map((u) => name(u.a)).join(', ') });
    if (!o.peak || total > o.peak.total) o.peak = mk();
    if (!o.peakLiving || c.hunters + c.others > o.peakLiving.hunters + o.peakLiving.others) o.peakLiving = mk();
    return c;
  };
  if (state === 'killed') {
    // everyone south of the forest who is not a boss dies now, at once; then he stands at the run's start until every body
    // has lain its corpse time, and only then is he set down at the forest's south entry
    const south = all.filter((a) => !hunterSet.has(a) && spawnOf.get(a.id)!.kind !== 'shogun' && spawnOf.get(a.id)!.pos.z < forestSouth);
    for (let k = 0; k < 400 && south.some((a) => !dead(a)); k++) {
      for (const a of south) if (!dead(a)) deliverHit(sim.context(scriptedInput(), FIXED_DT), a, makeHit(p, a, { kind: 'swipe' as never, damage: 9999, knockback: 0 }));
      step(scriptedInput());
    }
    expect(south.filter((a) => !dead(a)).map(name)).toEqual([]);
    for (let k = 0; k < Math.round((NINJA.corpseTime + 3) / FIXED_DT); k++) step(scriptedInput());
    Object.assign(p.pos, start);
    Object.assign(p.vel, { x: 0, y: 0, z: 0 });
  }
  cam.snap(p.pos, 0);
  const way: Vec3[] = bot === 'sprint' ? [{ x: X2.x, y: 0, z: X2.z }] : litWay(L0);
  const t0 = sim.time;
  let wp = 0, side = 1, lastAttack = -9;
  for (let n = 0; n < Math.round(1200 / FIXED_DT) && p.alive(); n++) {
    const t = sim.time;
    while (wp < way.length && Math.hypot(way[wp].x - p.pos.x, way[wp].z - p.pos.z) < 1.6) wp++;
    if (wp >= way.length) {
      o.arrived = true;
      break;
    }
    let yaw = Math.atan2(way[wp].x - p.pos.x, way[wp].z - p.pos.z), mag = bot === 'sprint' ? 1 : 0.4;
    const down: Action[] = ['forward'], pressed: Action[] = [];
    if (bot === 'sprint') down.push('sprint');
    const ri = rolls.findIndex((r) => r <= t && r > t - 0.05);
    if (ri >= 0) {
      rolls.splice(ri, 1);
      side = -side;
      down.push(side > 0 ? 'right' : 'left');
      pressed.push('dodge');
      mag = 1;
    } else if (bot === 'kill') {
      let tgt: B = null, td = 10;
      for (const h of hunters) {
        if (dead(h) || !cutAt.has(h.id) || t - cutAt.get(h.id)! > 4) continue;
        const v = h.view();
        if ((v.presence ?? 1) < 1 || v.untargetable) continue;
        const d = Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z);
        if (d < td) (tgt = h), (td = d);
      }
      if (tgt) {
        yaw = Math.atan2(tgt.pos.x - p.pos.x, tgt.pos.z - p.pos.z);
        mag = td > 1.6 ? 1 : 0.2;
        if (td <= 2.4 && t - lastAttack > 0.3) {
          pressed.push('attack');
          lastAttack = t;
        }
      }
    }
    const inp = scriptedInput(down, pressed, [], yaw);
    cam.yaw = yaw;
    cam.follow(p.pos, FIXED_DT, sim.physics);
    inp.cameraPos = { ...cam.position };
    inp.cameraPitch = cam.pitch;
    inp.aimDir = cam.forward();
    if (n > 60) o.camMax = Math.max(o.camMax, Math.hypot(cam.position.x - p.pos.x, cam.position.y - (p.pos.y + 1.5), cam.position.z - p.pos.z));
    inp.move = { x: inp.move.x * mag, y: inp.move.y * mag };
    step(inp);
    if (n < 5) continue; // (its first steps place every actor: a load, not a step of play)
    o.steps++;
    const c = measure();
    o.times.push({ ms: stepMs, dead: hunters.filter(dead).length, corpses: c.hunterCorpses, total: nUpd, bytes: stepBytes });
    if (n === 5) o.startCorpsesUpdating = c.hunterCorpses + c.otherCorpses;
  }
  o.died = !p.alive();
  o.t = sim.time - t0;
  o.killed = hunters.filter(dead).length;
  void existingHuntController;
  return o;
}

describe.runIf(RUN)('ENEMIES UPDATING AT ONCE in the forest (journey seed 1, the whole roster, activation on)', () => {
  it('the roster', () => {
    const L = base();
    const by = (f: (e: EnemySpawn) => string) => JSON.stringify(L.spawns.enemies.reduce((m: Record<string, number>, e) => ((m[f(e)] = (m[f(e)] ?? 0) + 1), m), {}));
    const z0 = Math.min(...L.hunts![0].bounds.map((q) => q.z)), z1 = Math.max(...L.hunts![0].bounds.map((q) => q.z));
    console.log(`[updates roster] ${L.spawns.enemies.length} enemies · ${by((e) => (isHunterSpawn(e) ? 'hunter' : e.boss ? `boss ${e.boss}` : (e.class ?? 'blade')))} · south / in / north of the forest (z ${z0.toFixed(0)}…${z1.toFixed(0)}): ${by((e) => (isHunterSpawn(e) ? 'hunter' : e.pos.z < z0 ? 'south' : e.pos.z > z1 ? 'north' : 'inside'))} · phantoms outside the hunt, south ${L.spawns.enemies.filter((e) => e.class === 'phantom' && !isHunterSpawn(e) && e.pos.z < z0).length}, north ${L.spawns.enemies.filter((e) => e.class === 'phantom' && !isHunterSpawn(e) && e.pos.z > z1).length} · EVERY WHITE OUTSIDE THE HUNT: ${L.spawns.enemies.filter((e) => e.class === 'phantom' && !isHunterSpawn(e)).map((e) => `#${e.id} group ${e.groupId} (${e.pos.x.toFixed(0)}, ${e.pos.z.toFixed(0)}) ${e.ambush ? `ROAD AMBUSH r ${e.ambush.radius}` : e.patrol ? 'patrol' : 'post'}`).join('; ')} · forts ${L.forts.map((f) => `${f.name} z ${((f.courtyard.min.z + f.courtyard.max.z) / 2).toFixed(0)}`).join(', ')} · wave ${HUNT_WAVES.wave}, lull ${HUNT_WAVES.lull}, stand ${HUNT_STAND.after}`);
  }, 900_000);
  it.runIf(env.P_TIME === '1')('what they cost', () => {
    const os = (globalThis as B).process.getBuiltinModule('os');
    const load = () => os.loadavg().map((q: number) => q.toFixed(0)).join(' / ');
    const l0 = load();
    run('kill', 'beaten', 1); // (the warm-up)
    const outs = Array.from({ length: N }, (_, k) => run('kill', 'beaten', k + 2));
    const l1 = load();
    const q = (xs: number[], f: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * f))];
    // (a step the collector ran in shows a FALL: left out, and counted)
    const alloc = (ts: Out['times']) => {
      const up = ts.map((t) => t.bytes).filter((b) => b >= 0);
      return up.length ? `mean ${(up.reduce((a, b) => a + b, 0) / up.length / 1024).toFixed(1)} KB, median ${(q(up, 0.5) / 1024).toFixed(1)} KB (${ts.length - up.length} steps with a collection left out)` : '-';
    };
    const line = (name: string, ts: Out['times']) => ts.length ? `${name}: ${ts.length} steps, ${(ts.reduce((a, t) => a + t.total, 0) / ts.length).toFixed(1)} updating on average, median ${q(ts.map((t) => t.ms), 0.5).toFixed(3)} ms, 95th ${q(ts.map((t) => t.ms), 0.95).toFixed(3)} ms, 99th ${q(ts.map((t) => t.ms), 0.99).toFixed(3)} ms, mean ${(ts.reduce((a, t) => a + t.ms, 0) / ts.length).toFixed(3)} ms; allocated a step: ${alloc(ts)}` : `${name}: no steps`;
    const all = outs.flatMap((o) => o.times);
    console.log(`[updates TIME] kill · beaten · ${N} runs after one warm-up · killed ${outs.map((o) => o.killed).join(' ')} · load ${l0} at the start, ${l1} at the end\n  ${[line('0–2 dead', all.filter((t) => t.dead <= 2)), line('8–12 dead', all.filter((t) => t.dead >= 8 && t.dead <= 12)), line('16–20 dead', all.filter((t) => t.dead >= 16 && t.dead <= 20)), line('22 or more dead', all.filter((t) => t.dead >= 22)), line('within 2 of its run\'s peak', outs.flatMap((o) => o.times.filter((t) => t.total >= o.peak.total - 2)))].join('\n  ')}`);
    for (const [k, o] of outs.entries()) console.log(`[updates TIME] run ${k + 2} alone: ${line('0–2 dead', o.times.filter((t) => t.dead <= 2))} · ${line('at the peak (within 2)', o.times.filter((t) => t.total >= o.peak.total - 2))}`);
    const e = run('kill', 'beaten', 2, true);
    const us = (c: { ms: number; n: number }) => `${((c.ms / Math.max(1, c.n)) * 1000).toFixed(1)} µs (${c.n})`;
    const c0 = performance.now();
    for (let i = 0; i < 1e5; i++) performance.now();
    console.log(`[updates TIME] each update timed apart (run 2, load ${load()}): a dead hunter's update ${us(e.cost.corpse)}, and its canSleep ${us(e.cost.corpseAsk)}; a living hunter's update ${us(e.cost.hunter)}; everyone else's ${us(e.cost.other)}; the timer itself ≈ ${(((performance.now() - c0) / 1e5) * 1000).toFixed(2)} µs a call`);
    expect(e.cost.corpse.n).toBeGreaterThan(0);
    for (const o of [...outs, e]) expect(o.arrived || o.died).toBe(true);
    for (const o of [...outs, e]) expect(o.camMax).toBeLessThan(CAM_GUARD);
  }, 3_600_000);
  if (env.P_TIME !== '1') for (const state of (env.P_STATE ?? 'beaten').split(',') as State[])
    for (const bot of (env.P_BOT ?? 'walk,sprint,kill').split(',') as Bot[])
      it(`${bot} · ${state}`, () => {
        const outs = Array.from({ length: N }, (_, k) => run(bot, state, k + 1));
        const say = (q: Peak) => `${q.total} (hunters alive ${q.hunters}, hunter corpses ${q.hunterCorpses}, others alive ${q.others}, other corpses ${q.otherCorpses}; ${q.thin} of them thinned) at (${q.at.x.toFixed(0)}, ${q.at.z.toFixed(0)}), ${q.t.toFixed(0)} s`;
        const top = outs.reduce((a, b) => (b.peak.total > a.peak.total ? b : a));
        const live = outs.reduce((a, b) => (b.peakLiving.hunters + b.peakLiving.others > a.peakLiving.hunters + a.peakLiving.others ? b : a));
        console.log(`[updates] ${bot} · ${state} · ${N} runs (${HP} pips) · arrived ${outs.filter((q) => q.arrived).length}, died ${outs.filter((q) => q.died).length} · THE MOST AT ONCE ${say(top.peak)} · by run ${outs.map((q) => q.peak.total).join(' ')} · steps at ${LIMIT_ENEMIES} or more ${outs.reduce((a, q) => a + q.over, 0)} of ${outs.reduce((a, q) => a + q.steps, 0)} · most LIVING ${say(live.peakLiving)} · hunters killed ${outs.map((q) => q.killed).join(' ')} · corpses updating at the start ${outs.map((q) => q.startCorpsesUpdating).join(' ')} · t ${outs.map((q) => q.t.toFixed(0)).join(' ')} · camera ≤ ${Math.max(...outs.map((q) => q.camMax)).toFixed(1)} m · keeper counted ${outs.every((q) => q.keeper)}`);
        console.log(`[updates who] ${bot} · ${state}, besides the hunters at that step: ${top.peak.who || 'none'}`);
        for (const q of outs) {
          expect(q.arrived || q.died).toBe(true);
          expect(q.camMax).toBeLessThan(CAM_GUARD);
        }
      }, 3_600_000);
});
