// THE GUARD OF THE HIDDEN SHURIKEN IS NO FREE KILL (the Mechanics Lead c775e34c): he alone of the waiting whites does not look and listen (`guardOnly`), so the row that he cannot be had for nothing
// by it: a player who comes up to him in plain view from outside his circle, at a run, a sprint or a sneak, never assassinates him, because the step into the circle wakes him first, 20 of 20; and
// the same from every growth that reaches into the circle. The control: with a circle of half a metre the same players do assassinate him. RUNS=20, SEEDS=1 for more.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Action, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { scriptedInput } from '../core/input';
import { Rng } from '../core/math';
import { Sim } from '../core/sim';
import { denseDepth } from '../mechanics/shared/growth';
import { buildJourney } from '../world/ascent/journey';
import { SAKURA_HIDDEN as H, SAKURA_HIDDEN_ON } from '../world/journey/sakuraHidden';
import { SAKURA_MAZE_ON, SAKURA_STEPS_ON } from '../world/journey/sakuraMaze';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { components } from './registry';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.RUNS ?? 20), SEEDS = (env.SEEDS ?? '1').split(',').map(Number);
type P2 = readonly [number, number];
const GAITS: Record<string, Action[]> = { run: ['forward'], sprint: ['forward', 'sprint'], sneak: ['forward', 'sneak'] };
const [WX, WZ] = H.white.at, [TX, TZ] = H.trigger.at;

/** He goes through `by`, round the white's side to his back (only from there the game offers it), then at him, and presses attack whenever the game offers the assassination. `woke`: s till the ambush springs; `killed`: s till he has him */
const comeUp = (level: Level, from: P2, by: readonly P2[], gait: string, seed: number) => {
  const r = new Rng(seed * 6151 + 11), side = seed % 2 ? 1 : -1, way: P2[] = [...by, [WX + side * r.range(1.1, 1.7), WZ - r.range(0, 0.5)], [WX + side * r.range(0, 0.3), WZ - r.range(0.9, 1.1)]];
  const sim = new Sim(level), p = components.createPlayer(sim, { ...level, spawns: { ...level.spawns, player: { x: from[0], y: sim.physics.groundHeight(from[0], from[1]).y + 0.01, z: from[1] }, playerYaw: 0 } });
  components.spawnSome(sim, level, level.spawns.enemies.filter((e) => e.id === H.white.id));
  const he = sim.actors.find((a) => a.id === H.white.id)!, o = { woke: Infinity, killed: Infinity, near: Infinity };
  let t = 0, next = 0;
  sim.events.on('ambush', (e) => { if (e.groupId === H.white.group) o.woke = Math.min(o.woke, t); });
  sim.events.on('assassinate', (e) => { if (e.targetId === H.white.id) o.killed = Math.min(o.killed, t); });
  for (; t < 14 && p.alive() && he.alive() && !Number.isFinite(o.woke) && !Number.isFinite(o.killed); t += FIXED_DT) {
    const q = way[next] ?? [he.pos.x, he.pos.z], d = Math.hypot(q[0] - p.pos.x, q[1] - p.pos.z);
    o.near = Math.min(o.near, Math.hypot(he.pos.x - p.pos.x, he.pos.z - p.pos.z));
    if (next < way.length && d < (next === way.length - 1 ? 0.35 : 0.6)) next++;
    sim.step(scriptedInput(GAITS[gait], (p as unknown as { hud(): { prompt: string | null } }).hud().prompt === 'Assassinate' ? ['attack'] : [], [], Math.atan2(q[0] - p.pos.x, q[1] - p.pos.z)), FIXED_DT);
  }
  return o;
};

describe.each(SEEDS)('the guard of the hidden shuriken, seed %i', (seed) => {
  let level: Level, blind: Level;
  beforeAll(() => {
    const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, SAKURA_HIDDEN_ON.on, SAKURA_STEPS_ON.on];
    SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = SAKURA_HIDDEN_ON.on = SAKURA_STEPS_ON.on = true;
    try { level = buildJourney(seed); } finally { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, SAKURA_HIDDEN_ON.on, SAKURA_STEPS_ON.on] = was; }
    blind = { ...level, spawns: { ...level.spawns, enemies: level.spawns.enemies.map((e) => (e.id === H.white.id ? { ...e, ambush: { ...e.ambush!, radius: 0.5 } } : e)) } };
  }, 600_000);

  /** the last places of the way in, from the first one outside his circle */
  const out = H.way.findIndex(([x, z]) => Math.hypot(x - TX, z - TZ) <= H.trigger.radius) - 1, start = H.way[out - 1] ?? H.way[out], IN = H.way.slice(out);
  const had = (q: ReturnType<typeof comeUp>) => Number.isFinite(q.killed) && q.killed <= q.woke;
  const tell = (what: string, r: ReturnType<typeof comeUp>[]) => console.log(`GUARD seed ${seed}: ${what}: of ${r.length} he woke in ${r.filter((q) => q.woke < q.killed).length}, was assassinated in ${r.filter(had).length}; the player came as near as ${Math.min(...r.map((q) => q.near)).toFixed(1)} m`);

  it.each(Object.keys(GAITS))('who comes up to him in plain view from outside his circle at a %s wakes him before he can assassinate him', (gait) => {
    expect(Math.hypot(start[0] - TX, start[1] - TZ), 'he starts outside the circle').toBeGreaterThan(H.trigger.radius);
    const r = Array.from({ length: RUNS }, (_, n) => comeUp(level, start, IN, gait, n + 1));
    tell(`in at a ${gait}`, r);
    expect(r.filter((q) => q.woke < q.killed).length, 'he wakes first').toBe(RUNS);
    expect(r.filter((q) => Number.isFinite(q.killed)).length, 'assassinated').toBe(0);
  }, 600_000);

  it('nor does one who starts from a growth inside his circle', () => {
    const sim = new Sim(level), places: P2[] = [];
    for (let x = TX - H.trigger.radius; x <= TX + H.trigger.radius; x += 0.75) for (let z = TZ - H.trigger.radius; z <= TZ + H.trigger.radius; z += 0.75) {
      if (Math.hypot(x - TX, z - TZ) > H.trigger.radius) continue;
      const y = sim.physics.groundHeight(x, z).y;
      if (denseDepth(sim, { x, y, z }) > 0 && sim.physics.isFree({ min: { x: x - 0.35, y: y + 0.4, z: z - 0.35 }, max: { x: x + 0.35, y: y + 1.7, z: z + 0.35 } })) places.push([x, z]);
    }
    const r = places.map((q, n) => comeUp(level, q, [], 'sneak', n + 1));
    if (r.length) tell('from growth inside the circle', r); else console.log(`GUARD seed ${seed}: no growth reaches inside his circle`);
    expect(places.filter((_, i) => had(r[i]))).toEqual([]);
  }, 600_000);

  it('CONTROL: with a circle of half a metre the same players assassinate him', () => {
    const r = Array.from({ length: RUNS }, (_, n) => comeUp(blind, start, IN, 'sneak', n + 1));
    tell('CONTROL, a circle of 0.5 m, in at a sneak', r);
    expect(r.filter(had).length).toBeGreaterThanOrEqual(Math.ceil(0.5 * RUNS));
  }, 600_000);
});
