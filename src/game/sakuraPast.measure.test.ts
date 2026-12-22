// THE MAZE'S FIGHTS HE NEED NOT TAKE (the Mechanics Lead's rows): a player who does not fight goes by the lit trail past the ford's three, the
// blue heavy and camp 2; and camp 2 and the ronin never join each other's fight. MEASURE=1 (RUNS=20) npx vitest run <this file>
import { describe, expect, it } from 'vitest';
import type { Actor, InputState } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput, scriptedInput } from '../core/input';
import { distXZ, Rng, yawOf } from '../core/math';
import { Sim } from '../core/sim';
import { decentBot, hintFor, type BenchEvent, type BotSense } from '../mechanics/combat/bench';
import { chestOf } from '../mechanics/shared/targeting';
import { MOVE } from '../mechanics/shared/tuning';
import { buildJourney } from '../world/ascent/journey';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { SAKURA_MAZE_ON, sakuraTrail } from '../world/journey/sakuraMaze';
import { components } from './registry';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const RUNS = Number(env.RUNS ?? 20), DEAD = new Set(['dead', 'assassinated']);
const med = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? NaN;

describe.runIf(env.MEASURE === '1')('the sakura maze: what he need not fight', () => {
  SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = true;
  const level = buildJourney(1), trail = sakuraTrail(), post = (id: number) => level.spawns.enemies.find((e) => e.id === id)!;
  const nearest = (x: number, z: number, from = 0) => trail.reduce((b, p, i) => (i >= from && Math.hypot(p[0] - x, p[1] - z) < Math.hypot(trail[b][0] - x, trail[b][1] - z) ? i : b), from);
  const at = (p: readonly number[], rng: Rng, sim: Sim, yaw: number) => {
    const x = p[0] + rng.range(-0.8, 0.8), z = p[1] + rng.range(-0.8, 0.8);
    return components.createPlayer(sim, { ...level, spawns: { ...level.spawns, player: { x, y: sim.physics.groundHeight(x, z).y, z }, playerYaw: yaw } });
  };

  /** He follows the trail from `from` to `to` and never strikes; there he stands `wait` seconds. `dodges`: he rolls out of a stroke he sees coming. */
  const past = (o: { ids: number[]; from: number; to: number; wait: number; gait: 'sprint' | 'run'; dodges: boolean; ground?: { x: number; z: number } }, seed: number) => {
    const rng = new Rng(seed * 7919 + 17), sim = new Sim(level), log: { id: number; hits: number; react: number }[] = [];
    const player = at(trail[o.from], rng, sim, Math.atan2(trail[o.from + 1][0] - trail[o.from][0], trail[o.from + 1][1] - trail[o.from][1]));
    sim.events.onAny((type, p) => {
      if (type !== 'enemyTelegraph') return;
      const e = p as unknown as { enemyId: number; duration: number };
      log.push({ id: e.enemyId, hits: sim.time + e.duration, react: sim.time + 0.25 + rng.range(-0.04, 0.04) });
    });
    components.spawnSome(sim, level, level.spawns.enemies.filter((e) => o.ids.includes(e.id)));
    const hp0 = player.hp(), noticed = new Map<number, number>(), men = () => sim.actors.filter((a) => o.ids.includes(a.id));
    let k = o.from, waited = 0, t = 0, lostOnWay = -1, came = Infinity;
    for (; t < 90 && player.alive() && waited < o.wait; t += FIXED_DT) {
      while (k < o.to && Math.hypot(trail[k][0] - player.pos.x, trail[k][1] - player.pos.z) < 2) k++;
      const there = k >= o.to;
      if (there) { waited += FIXED_DT; if (lostOnWay < 0) lostOnWay = hp0 - player.hp(); }
      for (const a of men()) {
        if (a.awareness() !== 'unaware' && !noticed.has(a.id)) noticed.set(a.id, k);
        if (o.ground && a.alive()) came = Math.min(came, Math.hypot(a.pos.x - o.ground.x, a.pos.z - o.ground.z));
      }
      const lead = MOVE.dodgeIFrameStart + FIXED_DT * 2, blow = o.dodges && log.some((q) => sim.time >= q.react && q.hits - sim.time <= lead && q.hits > sim.time && men().some((a) => a.id === q.id && distXZ(a.pos, player.pos) < 4.5));
      const yaw = Math.atan2(trail[k][0] - player.pos.x, trail[k][1] - player.pos.z);
      const i: InputState = there && !blow ? emptyInput() : scriptedInput(o.gait === 'sprint' ? ['forward', 'sprint'] : ['forward'], blow ? ['dodge'] : [], [], yaw);
      sim.step(i, FIXED_DT);
    }
    return { lost: lostOnWay < 0 ? hp0 - Math.max(0, player.hp()) : lostOnWay, all: hp0 - Math.max(0, player.hp()), died: !player.alive(), there: k >= o.to, t, noticed: [...noticed], came };
  };
  const rows = (name: string, o: Omit<Parameters<typeof past>[0], 'gait' | 'dodges'>) => {
    for (const gait of ['sprint', 'run'] as const) for (const dodges of [false, true]) {
      const r = Array.from({ length: RUNS }, (_, n) => past({ ...o, gait, dodges }, 501 + n));
      console.log(`PAST ${name} | ${gait}${dodges ? ', dodges' : ', never dodges'} | arrived ${r.filter((q) => q.there).length}/${RUNS}, died ${r.filter((q) => q.died).length} | hearts lost on the way: median ${med(r.map((q) => q.lost))}, worst ${Math.max(...r.map((q) => q.lost))}; with the wait, median ${med(r.map((q) => q.all))} | noticed in ${r.filter((q) => q.noticed.length).length}/${RUNS}${o.ground ? ` | they came to the next ground (16 m) in ${r.filter((q) => q.came < 16).length}/${RUNS}, nearest ${Math.min(...r.map((q) => q.came)).toFixed(1)} m` : ''} | noticed at trail points ${[...new Set(r.flatMap((q) => q.noticed.map(([id, k]) => `${id}@${trail[k].map((v) => v.toFixed(0)).join(',')}`)))].slice(0, 6).join(' ')}`);
    }
    expect(RUNS).toBeGreaterThan(0);
  };
  const heavy = post(112).pos, lieutenant = post(2500).pos;
  /** the last place on the trail, coming on from `from`, before it is `r` from `q` */
  const shortOf = (q: { x: number; z: number }, r: number, from: number) => { let k = from; while (k < trail.length - 1 && Math.hypot(trail[k][0] - q.x, trail[k][1] - q.z) > r) k++; return k; };
  const ford = nearest(62.4, -210);
  // (the next man is not in the level here: whoever comes to his ground came after the player. He waits there 10 s)
  it('the ford', () => rows('ford', { ids: [109, 110, 111], from: Math.max(0, nearest(62, -236)), to: shortOf(heavy, 12, ford), wait: 10, ground: heavy }), 3_000_000);
  it('the blue heavy', () => rows('heavy', { ids: [112], from: shortOf(heavy, 24, ford), to: shortOf(lieutenant, 12, nearest(heavy.x, heavy.z)), wait: 10, ground: lieutenant }), 3_000_000);
  it('camp 2, up the loop and down it', () => { const up = nearest(80, -133); rows('camp 2', { ids: [2503, 2504, 2505], from: up, to: nearest(40, -128, nearest(50.6, -80, up)), wait: 0.5 }); }, 3_000_000);

  /** He fights `ids` to the end from `back` trail points short of them; who of `others` ever stirs? */
  const joins = (ids: number[], others: number[], seed: number) => {
    const rng = new Rng(seed * 7919 + 17), sim = new Sim(level), log: BenchEvent[] = [], c = post(ids[0]).pos;
    sim.events.onAny((type, p) => log.push({ type, p: p as unknown as Record<string, unknown>, time: sim.time }));
    const a = rng.range(0, 6.28), player = at([c.x + Math.sin(a) * 5, c.z + Math.cos(a) * 5], rng, sim, a + Math.PI);
    components.spawnSome(sim, level, level.spawns.enemies.filter((e) => [...ids, ...others].includes(e.id)));
    const bot = decentBot(hintFor())(rng), men = () => sim.actors.filter((q) => ids.includes(q.id)), stirred = new Set<number>();
    let seen = 0, t = 0;
    for (; t < 90 && player.alive() && men().some((q) => q.alive()); t += FIXED_DT) {
      for (const q of sim.actors) if (others.includes(q.id) && q.awareness() !== 'unaware') stirred.add(q.id);
      const hud = player.hud(), events = log.slice(seen);
      seen = log.length;
      const sense: BotSense = {
        t: sim.time, me: player.view(), hp: hud.hp, ammo: hud.shuriken, abilities: hud.abilities ?? [], prompt: hud.prompt, events,
        enemies: men().map((q) => q.view()).filter((v) => !DEAD.has(v.anim)),
        projectiles: sim.projectiles.map((p) => p.view()).filter((v) => v.owner !== player.faction && !v.stuck),
        dist: (v) => Math.hypot(v.pos.x - player.pos.x, v.pos.z - player.pos.z), chest: (v) => ({ x: v.pos.x, y: v.pos.y + 1, z: v.pos.z }),
        aim: (q, down = [], pressed = [], released = []) => {
          const f = chestOf(player as unknown as Actor), d = { x: q.x - f.x, y: q.y - f.y, z: q.z - f.z }, l = Math.hypot(d.x, d.y, d.z) || 1, u = { x: d.x / l, y: d.y / l, z: d.z / l };
          const i = scriptedInput(down as never, pressed as never, released as never, yawOf(u));
          i.cameraPos = { x: f.x - u.x * 0.5, y: f.y - u.y * 0.5, z: f.z - u.z * 0.5 }; i.aimDir = u; i.cameraPitch = Math.asin(Math.max(-1, Math.min(1, u.y)));
          return i;
        },
      };
      sim.step(bot(sense), FIXED_DT);
    }
    return { won: !men().some((q) => q.alive()), died: !player.alive(), t, stirred: [...stirred] };
  };
  it('camp 2 and the ronin never join each other', () => {
    for (const [name, ids, others] of [["the ronin's fight", [2507], [2503, 2504, 2505]], ["camp 2's fight", [2503, 2504, 2505], [2507]]] as const) {
      const r = Array.from({ length: RUNS }, (_, n) => joins([...ids], [...others], 701 + n));
      console.log(`JOIN ${name} | won ${r.filter((q) => q.won).length}/${RUNS}, died ${r.filter((q) => q.died).length} | median ${med(r.map((q) => q.t)).toFixed(1)} s | someone else stirred in ${r.filter((q) => q.stirred.length).length}/${RUNS}`);
    }
    expect(RUNS).toBeGreaterThan(0);
  }, 3_000_000);
});
