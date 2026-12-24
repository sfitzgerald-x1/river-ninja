// THE FENCE OF THE WATCHTOWER CAMP (the user, version 10: "I cannot wall run the fence near the bandit camp, which is strange - and ruins and oppertunity for a cool entrance with a strike downward"):
// the real player comes up the path, runs along its straight leg, kicks off, flies over the camp's side and comes down on one of the two bandits at the fire with the drop attack. The captain's bar
// (09383932): a player who aims at it hits one of the two in 15 of 20, and nobody is ever left standing on the fence. RUNS=20, SEEDS=1 for more.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Action, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { scriptedInput } from '../core/input';
import { Rng } from '../core/math';
import { Sim } from '../core/sim';
import { buildJourney } from '../world/ascent/journey';
import { SAKURA_HIDDEN_ON } from '../world/journey/sakuraHidden';
import { FENCE_LINES, SAKURA_MAZE as S, SAKURA_MAZE_ON, SAKURA_STEPS_ON, sakuraTrail } from '../world/journey/sakuraMaze';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { components } from './registry';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.RUNS ?? 20), SEEDS = (env.SEEDS ?? '1').split(',').map(Number), /** (NOT PROVEN, AND KNOWN TO FAIL, on these grounds, all twelve run on 23 December: he starts to run lower there, and the camp's side stands 2.9 to 4.1 m over that place, on the other six 1.6 to 2.6: he hits in 1 to 6 of 20. Every
   *  player gets ground 1, the others only by `?seed=`, so the captain lets such grounds wait until after the maze is on main, 1fad39a8. He runs along the fence, and stands on it nowhere, on all twelve) */
  SHORT = [4, 5, 6, 7, 9, 11], Q = S.watch.straight, CAMP = S.camps.hollow.ids, BANDITS = CAMP.slice(0, 2);

const trail = sakuraTrail().filter(([x, z]) => z > -100 && z < -80 && x > 55);
/** One entrance. He knows the way and aims at the nearer bandit; where he starts, how he meets the fence, how near the corner he kicks off and when he jumps and dives vary as a hand does */
const entrance = (level: Level, seed: number) => {
  const r = new Rng(seed * 7919 + 5), at = { x: r.range(60.2, 61.6), z: r.range(-93.5, -91.5) }, leave = r.range(1, 2.5), meet = r.range(1.2, 3), hop = r.range(0.8, 1.6), corner = r.range(1, 4), second = r.range(0.35, 0.55), dash = r.range(0.15, 0.3), off = (r.range(-4, 4) * Math.PI) / 180, near = r.range(2.4, 3.6);
  const sim = new Sim(level), p = components.createPlayer(sim, { ...level, spawns: { ...level.spawns, player: { x: at.x, y: sim.physics.groundHeight(at.x, at.z).y + 0.01, z: at.z }, playerYaw: 0 } });
  components.spawnSome(sim, level, level.spawns.enemies.filter((e) => CAMP.includes(e.id)));
  const motor = (p as unknown as { motor: { mode: string } }).motor, body = p as unknown as { vel: { y: number } }, aim = sim.actors.find((a) => a.id === BANDITS[1])!, fence = level.solids.filter((s) => s.tag === 'camp-watch-cap' || s.tag === 'camp-watch-palisade');
  const o = { ran: 0, over: false, dived: false, hit: new Set<number>(), stood: 0, high: 0, at: '' };
  sim.events.on('hit', (e) => { if (e.attackerId === p.id && o.dived) o.hit.add(e.targetId); });
  sim.events.on('dropImpact', () => { o.at = `(${p.pos.x.toFixed(1)}, ${p.pos.z.toFixed(1)})`; });
  let runs = -1, kicked = -1, jumped = false, twice = -1, dashed = false;
  for (let t = 0; t < 5; t += FIXED_DT) {
    const press: Action[] = [], down: Action[] = ['forward', 'sprint'], far = Math.hypot(aim.pos.x - p.pos.x, aim.pos.z - p.pos.z);
    let yaw = 0;
    if (motor.mode === 'wallRun') { if (runs < 0) runs = t; o.ran += FIXED_DT; }
    if (kicked < 0) {
      // (along the path till just before the straight leg, then for a place on it, with a hop just before)
      if (runs < 0) {
        const on = trail.find(([, z]) => z > p.pos.z + 1.5)!;
        yaw = p.pos.z < Q.z0 - leave ? Math.atan2(on[0] + (at.x - 60.9) * 0.5 - p.pos.x, on[1] - p.pos.z) : Math.atan2(Q.x - p.pos.x, Math.max(0.3, Q.z0 + meet - p.pos.z));
      }
      if (!jumped && runs < 0 && Q.x - p.pos.x < hop) { press.push('jump'); jumped = true; }
      if (jumped) down.push('jump');
      if (motor.mode === 'wallRun' && t - runs > 0.15 && p.pos.z > Q.z1 - corner) { press.push('jump'); kicked = t; }
    } else {
      yaw = Math.atan2(aim.pos.x - p.pos.x, aim.pos.z - p.pos.z) + off;
      down.push('jump');
      if (far < 1.2) down.splice(0, 2);
      if (twice < 0 && t - kicked >= second) { press.push('jump'); twice = t; }
      if (twice >= 0 && !dashed && t - twice >= dash && far > 5) { press.push('dodge'); dashed = true; }
      if (o.over && !o.dived && far < near && body.vel.y < 0) press.push('attack');
    }
    sim.step(scriptedInput(down, press, [], yaw), FIXED_DT);
    if ((p.view() as unknown as { anim: string }).anim === 'dropAttack') o.dived = true;
    o.high = Math.max(o.high, p.pos.y - sim.physics.terrainHeight(p.pos.x, p.pos.z));
    if (kicked >= 0 && p.pos.z > Q.z1 + 0.6 && p.pos.x < Q.x) o.over = true;
    if (p.view().grounded && fence.some(({ box: b }) => Math.abs(b.max.y - p.pos.y) < 0.1 && p.pos.x > b.min.x - 0.35 && p.pos.x < b.max.x + 0.35 && p.pos.z > b.min.z - 0.35 && p.pos.z < b.max.z + 0.35)) o.stood++;
    if (!p.alive() || (o.at && o.dived)) break;
    if (o.over && p.view().grounded) break;
  }
  for (let t = 0; t < 0.2; t += FIXED_DT) sim.step(scriptedInput([], [], [], 0), FIXED_DT);
  return o;
};

type Line = { id: string; pts: { x: number; z: number; topY: number }[] };
const linesOf = (level: Level): Line[] => (level as unknown as { runLines: Line[] }).runLines.filter((l) => (FENCE_LINES as readonly string[]).includes(l.id));
/** the line walked at every `step` metres, with its direction and the side towards the trail */
const along = ({ pts }: Line, step: number) => pts.slice(1).flatMap((q, i) => {
  const p = pts[i], l = Math.hypot(q.x - p.x, q.z - p.z);
  return Array.from({ length: Math.max(1, Math.round(l / step)) }, (_, k, n = Math.max(1, Math.round(l / step))) => ({ x: p.x + ((q.x - p.x) * k) / n, z: p.z + ((q.z - p.z) * k) / n, t: [(q.x - p.x) / l, (q.z - p.z) / l] as const }));
});
/** One sprint at the curve, from the trail: he comes at the fence at `deg` to it, one way or the other, hops just before it or not, and holds on. How long he runs on it, how far, and does he end on the ground beside it */
const sprintAt = (level: Level, at: ReturnType<typeof along>[number], way: 1 | -1, deg: number, hop: boolean) => {
  const [tx, tz] = [at.t[0] * way, at.t[1] * way], [nx, nz] = [-at.t[1], at.t[0]], a = (deg * Math.PI) / 180, back = 2.4 / Math.sin(a);
  const dir = [tx * Math.cos(a) - nx * Math.sin(a), tz * Math.cos(a) - nz * Math.sin(a)], from = { x: at.x + nx * 0.4 - dir[0] * back, z: at.z + nz * 0.4 - dir[1] * back };
  const sim = new Sim({ ...level, spawns: { ...level.spawns, enemies: [] } }), y = sim.physics.groundHeight(from.x, from.z, sim.physics.terrainHeight(from.x, from.z) + 1).y;
  const p = components.createPlayer(sim, { ...level, spawns: { ...level.spawns, enemies: [], player: { x: from.x, y: y + 0.01, z: from.z }, playerYaw: Math.atan2(dir[0], dir[1]) } }), body = p as unknown as { vel: { x: number; y: number; z: number } }, motor = (p as unknown as { motor: { mode: string } }).motor;
  Object.assign(body.vel, { x: dir[0] * 12, y: 0, z: dir[1] * 12 });
  // (a run-up that begins behind another piece of the fence is none)
  const eye = (v: { x: number; z: number }) => ({ x: v.x, y: y + 1, z: v.z });
  const o = { ran: 0, m: 0, stood: 0, free: sim.physics.lineOfSight(eye(from), eye({ x: at.x + nx * 0.4, z: at.z + nz * 0.4 })), from: `(${from.x.toFixed(1)}, ${from.z.toFixed(1)})` };
  let jumped = false, began: { x: number; z: number } | null = null;
  for (let t = 0; t < 2.4; t += FIXED_DT) {
    const press: Action[] = [], d = Math.min(...along({ id: '', pts: [{ x: at.x - at.t[0] * 3, z: at.z - at.t[1] * 3, topY: 0 }, { x: at.x + at.t[0] * 3, z: at.z + at.t[1] * 3, topY: 0 }] }, 0.5).map((q) => Math.hypot(q.x - p.pos.x, q.z - p.pos.z)));
    if (hop && !jumped && d < 1.4) { press.push('jump'); jumped = true; }
    const before = { ...p.pos };
    sim.step(scriptedInput(['forward', 'sprint', ...(jumped ? (['jump'] as Action[]) : [])], press, [], Math.atan2(dir[0], dir[1])), FIXED_DT);
    // (a tree in the way of his run-up is no matter of the fence's)
    if (!began && d > 1 && Math.hypot(p.pos.x - before.x, p.pos.z - before.z) < 0.05) o.free = false;
    if (motor.mode === 'wallRun') { began ??= { ...p.pos }; o.ran += FIXED_DT; o.m = Math.max(o.m, Math.hypot(p.pos.x - began.x, p.pos.z - began.z)); }
    else if (began && p.view().grounded) break;
  }
  for (let t = 0; t < 0.5; t += FIXED_DT) { sim.step(scriptedInput([], [], [], 0), FIXED_DT); if (p.view().grounded && p.pos.y - sim.physics.terrainHeight(p.pos.x, p.pos.z) > 2) o.stood++; }
  return o;
};

describe.each(SEEDS)('the fence of the watchtower camp, seed %i', (seed) => {
  let level: Level;
  beforeAll(() => {
    const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, SAKURA_HIDDEN_ON.on, SAKURA_STEPS_ON.on];
    SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = SAKURA_HIDDEN_ON.on = SAKURA_STEPS_ON.on = true;
    try { level = buildJourney(seed); } finally { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, SAKURA_HIDDEN_ON.on, SAKURA_STEPS_ON.on] = was; }
  }, 600_000);
  it('the curve along the trail, from its first post on: at every metre, both ways, a sprint at it becomes a run', () => {
    for (const line of linesOf(level)) for (const way of [1, -1] as const) {
      const spots = along(line, 1), end = line.pts[way > 0 ? line.pts.length - 1 : 0];
      // (not in its last 3.5 m: there it ends, and at his sprint that is a quarter of a second)
      const r = spots.filter((q) => Math.hypot(q.x - end.x, q.z - end.z) > 3.5).flatMap((q, i) => [[25, true], [35, false], [40, true]].map(([deg, hop]) => ({ q, i, deg, hop, ...sprintAt(level, q, way, deg as number, hop as boolean) }))), tried = r.filter((o) => o.free), ran = tried.filter((o) => o.ran >= 0.25);
      console.log(`FENCE CURVE seed ${seed} ${line.id} ${way > 0 ? 'on the way in' : 'on the way back'}: a run in ${ran.length} of ${tried.length} (${r.length - tried.length} with no free run-up); the longest ${Math.max(...r.map((o) => o.ran)).toFixed(2)} s, ${Math.max(...r.map((o) => o.m)).toFixed(1)} m; stood up there ${r.filter((o) => o.stood).length}`);
      for (const o of tried.filter((q) => q.ran < 0.25)) console.log(`FENCE CURVE   no run at (${o.q.x.toFixed(1)}, ${o.q.z.toFixed(1)}), ${o.deg}°, ${o.hop ? 'with a hop' : 'on foot'}, from ${o.from}: ${o.ran.toFixed(2)} s`);
      expect(tried.length, `${line.id}: enough free run-ups`).toBeGreaterThan(20);
      expect(ran.length / tried.length, `${line.id}, ${way > 0 ? 'in' : 'back'}`).toBeGreaterThanOrEqual(0.9);
      expect(r.filter((o) => o.stood).length, 'he stands on the fence').toBe(0);
    }
  }, 900_000);
  it('he runs along it, leaps over the camp’s side and comes down on a bandit at the fire', () => {
    const r = Array.from({ length: RUNS }, (_, n) => entrance(level, n + 1)), n = (f: (q: (typeof r)[number]) => boolean) => r.filter(f).length;
    const hit = n((q) => BANDITS.some((b) => q.hit.has(b)));
    console.log(`FENCE seed ${seed}: of ${RUNS} he ran along it for 0.2 s in ${n((q) => q.ran >= 0.2)}, came over it in ${n((q) => q.over)}, dived in ${n((q) => q.dived)}, hit a bandit in ${hit}, both in ${n((q) => BANDITS.every((b) => q.hit.has(b)))}; stood on it in ${n((q) => q.stood > 0)}; up to ${Math.max(...r.map((q) => q.high)).toFixed(1)} m over the ground`);
    r.forEach((q, i) => { if (!BANDITS.some((b) => q.hit.has(b))) console.log(`FENCE   run ${i + 1}: ran ${q.ran.toFixed(2)} s, ${q.over ? 'over' : 'not over'}, ${q.dived ? `dived at ${q.at}` : 'no dive'}, ${q.high.toFixed(1)} m high`); });
    expect(n((q) => q.ran >= 0.2), 'he runs along it').toBeGreaterThanOrEqual(Math.ceil(0.9 * RUNS));
    if (!SHORT.includes(seed)) expect(hit, 'he hits one of the two').toBeGreaterThanOrEqual(Math.ceil(0.75 * RUNS));
    expect(n((q) => q.stood > 0), 'he stands on the fence').toBe(0);
  }, 600_000);
});
