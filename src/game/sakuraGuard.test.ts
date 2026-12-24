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
import { FENCE_LINES, SAKURA_MAZE_ON, SAKURA_STEPS_ON } from '../world/journey/sakuraMaze';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { components } from './registry';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.RUNS ?? 20), SEEDS = (env.SEEDS ?? '1').split(',').map(Number);
type P2 = readonly [number, number];
const GAITS: Record<string, Action[]> = { run: ['forward'], sprint: ['forward', 'sprint'], sneak: ['forward', 'sneak'] };
const [WX, WZ] = H.white.at, [TX, TZ] = H.trigger.at;

/** He goes through `by`, round the white's side to his back (only from there the game offers it), then at him, and presses attack whenever the game offers the assassination. `woke`: s till the ambush springs; `killed`: s till he has him */
const comeUp = (level: Level, from: P2, by: readonly P2[], gait: string, seed: number, jump?: { y: number; at: 'him' | 'find' }) => {
  const r = new Rng(seed * 6151 + 11), side = seed % 2 ? 1 : -1, way: P2[] = jump ? (jump.at === 'find' ? [H.find.at] : []) : [...by, [WX + side * r.range(1.1, 1.7), WZ - r.range(0, 0.5)], [WX + side * r.range(0, 0.3), WZ - r.range(0.9, 1.1)]];
  const sim = new Sim(level), p = components.createPlayer(sim, { ...level, spawns: { ...level.spawns, player: { x: from[0], y: jump ? jump.y : sim.physics.groundHeight(from[0], from[1]).y + 0.01, z: from[1] }, playerYaw: 0 } });
  components.spawnSome(sim, level, level.spawns.enemies.filter((e) => e.id === H.white.id));
  const he = sim.actors.find((a) => a.id === H.white.id)!, o = { woke: Infinity, killed: Infinity, near: Infinity, find: Infinity, hit: Infinity };
  let t = 0, next = 0;
  sim.events.on('ambush', (e) => { if (e.groupId === H.white.group) o.woke = Math.min(o.woke, t); });
  sim.events.on('assassinate', (e) => { if (e.targetId === H.white.id) o.killed = Math.min(o.killed, t); });
  sim.events.on('hit', (e) => { if (e.targetId === H.white.id) o.hit = Math.min(o.hit, t); });
  for (; t < 14 && p.alive() && he.alive() && !Number.isFinite(o.woke) && !Number.isFinite(o.killed); t += FIXED_DT) {
    const q = way[next] ?? [he.pos.x, he.pos.z], d = Math.hypot(q[0] - p.pos.x, q[1] - p.pos.z);
    o.near = Math.min(o.near, Math.hypot(he.pos.x - p.pos.x, he.pos.z - p.pos.z));
    // (within reach of the shuriken: generous, he takes it from nearer)
    if (Math.hypot(H.find.at[0] - p.pos.x, H.find.at[1] - p.pos.z) < 2) o.find = Math.min(o.find, t);
    if (next < way.length && d < (next === way.length - 1 ? 0.35 : 0.6)) next++;
    // (out of a jump he also dives at him, as soon as he is over the ground and near enough)
    const dive = !!jump && jump.at === 'him' && !p.view().grounded && d < 4;
    sim.step(scriptedInput(GAITS[gait], dive || (p as unknown as { hud(): { prompt: string | null } }).hud().prompt === 'Assassinate' ? ['attack'] : [], [], Math.atan2(q[0] - p.pos.x, q[1] - p.pos.z)), FIXED_DT);
  }
  return o;
};

/** From a run on the curved fence beside the clearing (`Level.runLines`): he comes at it out of a sprint on the trail, runs, kicks off, turns in the air and goes over it with the second jump and the dash, at the white or
 *  at the shuriken, and strikes as soon as he can. `ran`: s on the fence; `inside`: he came down beyond it, within the clearing */
const overTheFence = (level: Level, spot: { x: number; z: number; t: P2 }, way: 1 | -1, at: 'him' | 'find', seed: number) => {
  const r = new Rng(seed * 4099 + 3), a = r.range(0.45, 0.8), n: P2 = [-spot.t[1], spot.t[0]], u: P2 = [spot.t[0] * way, spot.t[1] * way], back = 2.2 / Math.sin(a), d: P2 = [u[0] * Math.cos(a) - n[0] * Math.sin(a), u[1] * Math.cos(a) - n[1] * Math.sin(a)];
  const from = { x: spot.x + n[0] * 0.4 - d[0] * back, z: spot.z + n[1] * 0.4 - d[1] * back }, sim = new Sim(level), y = sim.physics.groundHeight(from.x, from.z, sim.physics.terrainHeight(from.x, from.z) + 1).y;
  const p = components.createPlayer(sim, { ...level, spawns: { ...level.spawns, player: { ...from, y: y + 0.01 }, playerYaw: Math.atan2(d[0], d[1]) } });
  components.spawnSome(sim, level, level.spawns.enemies.filter((e) => e.id === H.white.id));
  const he = sim.actors.find((q) => q.id === H.white.id)!, body = p as unknown as { vel: { x: number; y: number; z: number } }, motor = (p as unknown as { motor: { mode: string } }).motor;
  Object.assign(body.vel, { x: d[0] * 12, y: 0, z: d[1] * 12 });
  const o = { ran: 0, inside: false, woke: Infinity, killed: Infinity, find: Infinity, near: Infinity }, hop = r.range(0.9, 1.6), run = r.range(0.2, 0.9), second = r.range(0.12, 0.5), dash = r.range(0.1, 0.3);
  let t = 0, jumped = false, began = -1, kicked = -1, twice = -1, dashed = false;
  sim.events.on('ambush', (e) => { if (e.groupId === H.white.group) o.woke = Math.min(o.woke, t); });
  sim.events.on('assassinate', (e) => { if (e.targetId === H.white.id) o.killed = Math.min(o.killed, t); });
  for (; t < 5 && p.alive() && he.alive() && !Number.isFinite(o.killed); t += FIXED_DT) {
    const goal: P2 = at === 'find' ? H.find.at : [he.pos.x, he.pos.z], press: Action[] = [], down: Action[] = ['forward', 'sprint'];
    let yaw = Math.atan2(d[0], d[1]);
    if (motor.mode === 'wallRun') { if (began < 0) began = t; o.ran += FIXED_DT; }
    if (kicked < 0) {
      if (!jumped && began < 0 && Math.abs((spot.x - p.pos.x) * n[0] + (spot.z - p.pos.z) * n[1]) < hop) { press.push('jump'); jumped = true; }
      if (jumped) down.push('jump');
      if (began >= 0 && (t - began > run || motor.mode !== 'wallRun')) { press.push('jump'); kicked = t; }
    } else {
      yaw = Math.atan2(goal[0] - p.pos.x, goal[1] - p.pos.z);
      down.push('jump');
      if (twice < 0 && t - kicked >= second) { press.push('jump'); twice = t; }
      if (twice >= 0 && !dashed && t - twice >= dash) { press.push('dodge'); dashed = true; }
    }
    const far = Math.hypot(he.pos.x - p.pos.x, he.pos.z - p.pos.z);
    o.near = Math.min(o.near, far);
    if (Math.hypot(H.find.at[0] - p.pos.x, H.find.at[1] - p.pos.z) < 2) o.find = Math.min(o.find, t);
    if (p.view().grounded && kicked >= 0 && Math.hypot(p.pos.x - TX, p.pos.z - TZ) < H.trigger.radius) o.inside = true;
    if ((at === 'him' && !p.view().grounded && far < 4) || (p as unknown as { hud(): { prompt: string | null } }).hud().prompt === 'Assassinate') press.push('attack');
    sim.step(scriptedInput(down, press, [], yaw), FIXED_DT);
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

  it('nor does one who comes over the curved fence out of a wall run, and he does not get at the shuriken unseen', () => {
    const line = (level as unknown as { runLines: { id: string; pts: { x: number; z: number }[] }[] }).runLines.find((l) => l.id === FENCE_LINES[1])!, spots: { x: number; z: number; t: P2 }[] = [];
    line.pts.slice(1).forEach((q, k) => { const b = line.pts[k], l = Math.hypot(q.x - b.x, q.z - b.z); if (Math.hypot(b.x - TX, b.z - TZ) < H.trigger.radius + 14) spots.push({ x: b.x, z: b.z, t: [(q.x - b.x) / l, (q.z - b.z) / l] }); });
    const r = Array.from({ length: Math.max(240, RUNS * 12) }, (_, n) => overTheFence(level, spots[(n * 7) % spots.length], n % 2 ? 1 : -1, n % 4 < 2 ? 'him' : 'find', n + 1)), into = r.filter((q) => q.inside);
    console.log(`GUARD seed ${seed}: over the curved fence out of a run: of ${r.length} he ran in ${r.filter((q) => q.ran >= 0.2).length}, got into the clearing in ${into.length}; there the guard woke in ${into.filter((q) => Number.isFinite(q.woke)).length}; within 2 m of the shuriken before he woke ${r.filter((q) => q.find < q.woke).length}, assassinated ${r.filter((q) => Number.isFinite(q.killed)).length}; as near as ${Math.min(...r.map((q) => q.near)).toFixed(1)} m`);
    expect(r.filter((q) => q.ran >= 0.2).length, 'he does run on the fence').toBeGreaterThan(0.8 * r.length);
    expect(into.filter((q) => !Number.isFinite(q.woke)).length, 'in the clearing and the guard asleep').toBe(0);
    expect(r.filter((q) => q.find < q.woke).length, 'at the shuriken before he wakes').toBe(0);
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

  // (the Mechanics Lead 14d19ad9: a hard jump over the wedge of trunks and stones into the clearing's south-east edge may stay. The movement audit's two landing places, b8459f68: the second in the air)
  it.each([[42.8, 6.7, -78.2], [42.2, 9.5, -79.9]])('who jumps into the clearing at (%f, %f, %f) wakes him before he can kill him, dive at him or reach the shuriken', (x, y, z) => {
    for (const at of ['him', 'find'] as const) {
      const r = Array.from({ length: RUNS }, (_, n) => { const k = new Rng(n * 97 + 3); return comeUp(level, [x + k.range(-0.15, 0.15), z + k.range(-0.15, 0.15)], [], 'sprint', n + 1, { y: y + 0.05, at }); });
      tell(`out of a jump at (${x}, ${y}, ${z}), at ${at}`, r);
      expect(r.filter((q) => Number.isFinite(q.woke)).length, 'he wakes').toBe(RUNS);
      expect(r.filter((q) => had(q) || q.hit <= q.woke || q.find <= q.woke).length, 'killed, hit or passed before he woke').toBe(0);
    }
  }, 600_000);

  it('CONTROL: with a circle of half a metre the same players assassinate him', () => {
    const r = Array.from({ length: RUNS }, (_, n) => comeUp(blind, start, IN, 'sneak', n + 1));
    tell('CONTROL, a circle of 0.5 m, in at a sneak', r);
    expect(r.filter(had).length).toBeGreaterThanOrEqual(Math.ceil(0.5 * RUNS));
  }, 600_000);
});
