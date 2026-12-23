// @ts-nocheck
// PROOF ONLY, never to be merged: the stair's search with six awake, and where a bandit could be cut off from his post
import { describe, expect, it } from 'vitest';
import { cameraPasses, ThirdPersonCamera } from '../core/camera';
import type { Action, Actor, InputState, Solid } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput, scriptedInput } from '../core/input';
import { closestPointOnBox, dist3, Rng, yawOf, type Vec3 } from '../core/math';
import { Sim } from '../core/sim';
import { BANDIT_AI, BanditActor } from '../mechanics/bandit/bandit';
import { GroundPlanner, isPartial, PENDING } from '../mechanics/bandit/groundPath';
import { createPlayer } from '../mechanics/player';
import { inp } from '../mechanics/player/testkit';
import { chestOf } from '../mechanics/shared/targeting';
import { COMBAT } from '../mechanics/shared/tuning';
import { buildJourney } from '../world/ascent/journey';
import { SAKURA_MAZE as S, SAKURA_MAZE_ON, sakuraTrail } from '../world/journey/sakuraMaze';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { components } from './registry';

type Held = Actor & { vel: Vec3; health: { hp: number; max: number; invuln: number } };
type Foe = Actor & { notice(c: unknown, at: Vec3, why: string): void };

describe('the watchtower camp in the sakura maze', () => {
  const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on];
  SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = true;
  const level = buildJourney(1);
  [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on] = was;
  const ARCHER = 2509, BANDITS = [2507, 2508], camp = S.camps.hollow, K = S.watch, trail = sakuraTrail();
  const { physics } = new Sim(level), h = (x: number, z: number) => physics.terrainHeight(x, z);
  const floor = level.solids.find((s) => s.tag === 'camp-watch-floor')!.box, roof = level.solids.filter((s) => s.tag === 'camp-watch-roof').map((s) => s.box);
  const mid: Vec3 = { x: (floor.min.x + floor.max.x) / 2, y: floor.max.y, z: (floor.min.z + floor.max.z) / 2 };
  const ground = (x: number, z: number): Vec3 => ({ x, y: h(x, z), z }), fire = ground(...(camp.fire as [number, number]));
  const spawn = (sim: Sim, ids: number[]) => components.spawnSome(sim, level, level.spawns.enemies.filter((e) => ids.includes(e.id)));
  const foe = (sim: Sim, id: number) => sim.actors.find((a) => a.id === id) as Foe;
  /** he stands at `at`, unhurt */
  const hold = (p: Held, at: Vec3) => { Object.assign(p.pos, at); Object.assign(p.vel, { x: 0, y: 0, z: 0 }); p.health.hp = p.health.max; p.health.invuln = 5; };
  const secs = (s: number) => Math.round(s / FIXED_DT);

  const post = (id: number) => level.spawns.enemies.find((e) => e.id === id)!.pos;
  const run = (ids: number[], n: number) => {
    const [cx, cz] = S.clearings.hollow, rng = new Rng(4001 + n), sim = new Sim(level), p = createPlayer({ spawn: { ...mid, y: mid.y + 0.01 }, yaw: 0 }) as unknown as Held;
    sim.add(p as never); spawn(sim, ids);
    const hit = new Set<number>(), tell = new Set<number>(), up = new Set<number>(); let phase = 0, cost = 0, asks = 0;
    sim.events.on('hit', (e) => { if (e.targetId === p.id && phase === 0) hit.add((e as any).sourceId ?? (e as any).attackerId ?? -1); });
    sim.events.on('enemyTelegraph', (e) => { if (phase === 0) tell.add((e as any).enemyId); });
    const ms = ids.map((id) => foe(sim, id) as any), step = (at: Vec3, soft: boolean) => { hold(p, at); if (soft) p.health.invuln = 0; sim.step(emptyInput(), FIXED_DT); };
    step(mid, false);
    for (const m of ms) {
      for (let tries = 0; tries < 200; tries++) {
        const a = rng.range(0, Math.PI * 2), r = rng.range(1, 7), at = ground(cx + Math.sin(a) * r, cz + Math.cos(a) * r);
        if (!sim.physics.isFree({ min: { x: at.x - 0.5, y: at.y + 0.4, z: at.z - 0.5 }, max: { x: at.x + 0.5, y: at.y + 2, z: at.z + 0.5 } })) continue;
        Object.assign(m.pos, at); break;
      }
      m.notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'group');
      if (m.takeWayUp) { const f = m.takeWayUp.bind(m); m.takeWayUp = (c: any, t: any) => { const t0 = performance.now(), r = f(c, t); cost = Math.max(cost, performance.now() - t0); asks++; return r; }; }
      m.no = m.yes = 0;
      if (m.pathOk) { const f = m.pathOk.bind(m); m.pathOk = (...a: any[]) => { const r = f(...a); if (r) m.yes++; else m.no++; return r; }; }
    }
    let t = 0; const all = () => ms.every((m) => up.has(m.id) && tell.has(m.id));
    for (; t < 25 && !all(); t += FIXED_DT) { step(mid, true); for (const m of ms) if (m.view().grounded && mid.y - m.pos.y <= BANDIT_AI.swingDy) up.add(m.id); }
    const stuck = ms.filter((m) => !up.has(m.id) || !tell.has(m.id)).map((m) => `${m.id} up ${up.has(m.id)} swing ${tell.has(m.id)} at (${m.pos.x.toFixed(1)}, ${m.pos.y.toFixed(1)}, ${m.pos.z.toFixed(1)}) ${m.awareness()} ${m.debug().action}`);
    // he is gone: do they walk home?
    phase = 1; const away = ground(mid.x + 70, mid.z); away.y += 0.01;
    const last = ms.map((m) => ({ ...m.pos })); let still = ms.map(() => 0); const ice: string[] = [];
    for (let k = 0; k < 70 * 60; k++) {
      if (k === 68 * 60) for (const m of ms) m.no = m.yes = 0;
      step(away, false);
      if (k >= 60 * 60) ms.forEach((m, i) => { still[i] = Math.max(still[i], Math.hypot(m.pos.x - last[i].x, m.pos.z - last[i].z)); });
      else ms.forEach((m, i) => { last[i] = { ...m.pos }; });
    }
    const home = ms.map((m, i) => { const q = post(m.id), d = Math.hypot(m.pos.x - q.x, m.pos.z - q.z), ok = d < 3;
      if (!ok) ice.push(`${m.id} ${d.toFixed(1)} m from post at (${m.pos.x.toFixed(2)}, ${m.pos.y.toFixed(2)}, ${m.pos.z.toFixed(2)}) ${m.awareness()}, moved ${still[i].toFixed(2)} m in the last 10 s, path ok ${m.yes} refused ${m.no}, ground under his middle ${sim.physics.groundHeight(m.pos.x, m.pos.z, m.pos.y + 0.5).y.toFixed(2)}`); return ok; });
    return { good: all(), t, stuck, home: home.every(Boolean), ice, cost, asks, hits: hit.size };
  };
  it('SIX', () => {
    // the work itself, countable on any machine: units of the shared step budget (GRID.stepWork 100), new cells (1 each), the planner's own ms
    let units = 0, cells = 0, plan = 0; const P = GroundPlanner.prototype as any, spend0 = P.spend, path0 = P.path;
    P.spend = function (u: number, cell?: boolean) { const ok = spend0.call(this, u, cell); if (ok) { units += u; if (u === 1) cells++; } return ok; };
    P.path = function (...a: any[]) { const t0 = performance.now(); try { return path0.apply(this, a); } finally { plan += performance.now() - t0; } };
    const base = level.spawns.enemies.find((e) => e.id === 2508)!, [cx, cz] = S.clearings.hollow;
    for (let n = 0; n < 10; n++) {
      const rng = new Rng(9001 + n), sim = new Sim(level), p = createPlayer({ spawn: { ...mid, y: mid.y + 0.01 }, yaw: 0 }) as unknown as Held;
      sim.add(p as never); const list: any[] = [];
      for (let t = 0; t < 400 && list.length < 6; t++) {
        const a = rng.range(0, Math.PI * 2), r = rng.range(2, 8), at = ground(cx + Math.sin(a) * r, cz + Math.cos(a) * r);
        if (list.some((q) => Math.hypot(q.pos.x - at.x, q.pos.z - at.z) < 1.2) || !sim.physics.isFree({ min: { x: at.x - 0.5, y: at.y + 0.4, z: at.z - 0.5 }, max: { x: at.x + 0.5, y: at.y + 2, z: at.z + 0.5 } })) continue;
        list.push({ ...base, id: 991000 + list.length, pos: at });
      }
      components.spawnSome(sim, level, list);
      const ms = list.map((q) => foe(sim, q.id) as any); let step = 0; const idle: number[] = []; const per: { t: number; ms: number; who: string }[] = [];
      for (const m of ms) for (const f of ['takeWayUp', 'goHome']) { const g = m[f].bind(m); m[f] = (...a: any[]) => { const t0 = performance.now(), r = g(...a); step += performance.now() - t0; return r; }; }
      const go = (at: Vec3, soft: boolean, tag: string) => { hold(p, at); if (soft) p.health.invuln = 0; step = units = cells = plan = 0; sim.step(emptyInput(), FIXED_DT); per.push({ t: sim.time, ms: step, who: tag, n: idle.length, units, cells, plan } as any); const c0 = performance.now(); let x = 0; for (let q = 0; q < 200000; q++) x += Math.sqrt(q); idle.push(performance.now() - c0 + (x < 0 ? 1 : 0)); };
      go(mid, false, 'start'); for (const m of ms) m.notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'group');
      const up = new Set<number>(); for (let k = 0; k < 25 * 60; k++) { go(mid, true, 'up'); for (const m of ms) if (m.view().grounded && mid.y - m.pos.y <= BANDIT_AI.swingDy) up.add(m.id); }
      const away = ground(mid.x + 70, mid.z); away.y += 0.01; for (let k = 0; k < 90 * 60; k++) go(away, false, 'home');
      const home = ms.filter((m, i) => Math.hypot(m.pos.x - list[i].pos.x, m.pos.z - list[i].pos.z) < 1).length, top = [...per].sort((a, b) => b.ms - a.ms);
      ms.forEach((m, i) => { const d = Math.hypot(m.pos.x - list[i].pos.x, m.pos.z - list[i].pos.z); if (d >= 1) console.log(`[six]   ${m.id} ${d.toFixed(1)} m from its post (${list[i].pos.x.toFixed(1)}, ${list[i].pos.z.toFixed(1)}) at (${m.pos.x.toFixed(2)}, ${m.pos.y.toFixed(2)}, ${m.pos.z.toFixed(2)}) seated ${m.seated} ${m.awareness()} home ${JSON.stringify(m.home && { stage: m.home.stage, none: m.home.none, i: m.home.way?.i })}`); });
      { const q = per as any[], most = q.reduce((a, b) => (b.cells > a.cells ? b : a)), med = [...idle].sort((a, b) => a - b)[idle.length >> 1], first = q.find((r) => r.cells > 0), bad = q.filter((r) => r.ms > 8 && idle[r.n] <= 2 * med);
        console.log(`[six] LIMITS run ${n}: most new cells in a step ${most.cells} | steps over 3 ms: ${q.filter((r) => r.ms > 3).length} of ${q.length} | first question ${first ? first.ms.toFixed(1) : '-'} ms | fixed work median ${med.toFixed(2)} ms | over 8 ms with the fixed work at its usual speed: ${bad.length ? bad.map((r) => `${r.ms.toFixed(1)} ms at ${r.t.toFixed(1)} s (planner ${r.plan.toFixed(1)} ms, ${r.cells} cells, fixed work ${idle[r.n].toFixed(2)})`).join(', ') : 'none'}`); }
      console.log(`[six] run ${n}: ${ms.length} awake, ever up ${up.size}, home ${home} | worst steps ${top.slice(0, 8).map((q: any) => `${q.ms.toFixed(1)} ms at ${q.t.toFixed(1)} s (${q.who}; planner ${q.plan.toFixed(1)} ms, ${q.units.toFixed(0)} units, ${q.cells} cells; fixed work after it ${idle[q.n].toFixed(2)})`).join(', ')} | most units in a step ${Math.max(...per.map((q: any) => q.units)).toFixed(0)}, most cells ${Math.max(...per.map((q: any) => q.cells))} | steps over 3 ms ${per.filter((q) => q.ms > 3).length} of ${per.length} | the same fixed work every step: median ${[...idle].sort((a, b) => a - b)[idle.length >> 1].toFixed(2)} ms, worst ${Math.max(...idle).toFixed(2)} ms`);
    }
    P.spend = spend0; P.path = path0;
  }, 900_000);
  it('HOME', () => {
    // every bandit who asks for ways himself (no King's man, no lieutenant): places within 24 m he can walk to from his post and not back from
    let men = 0, places = 0, reach = 0; const out: string[] = [];
    const list = level.spawns.enemies, t0 = performance.now();
    const sim = new Sim(level), ph = sim.physics; const p = createPlayer({ spawn: { ...mid, y: mid.y + 0.01 }, yaw: 0 }); sim.add(p as never);
    components.spawnSome(sim, level, list); sim.step(emptyInput(), FIXED_DT);
    const g = new GroundPlanner(ph, 0.45, 1.75, BANDIT_AI.maxDrop); g.sync(); let clock = 0;
    const ask = (a: Vec3, b: Vec3) => { let r: any; let n = 0; do { r = g.path(a, b, 1, (clock += FIXED_DT)); } while (r === PENDING && ++n < 4000); return r === PENDING ? 'unknown' : r === null ? 'none' : isPartial(r) ? 'unproven' : 'way'; };
    for (const m of sim.actors as any[]) {
      if (!(m instanceof BanditActor) || !(m as any).findsWays()) continue;
      men++; const q = (m as any).post as Vec3, post = { x: q.x, y: ph.groundHeight(q.x, q.z, q.y + 0.4).y, z: q.z }, bad: string[] = []; const kinds: Record<string, number> = {};
      for (let dx = -24; dx <= 24; dx += 3) for (let dz = -24; dz <= 24; dz += 3) {
        if (Math.hypot(dx, dz) > 24) continue;
        const x = post.x + dx, z = post.z + dz, y = ph.groundHeight(x, z, post.y + 5).y;
        if (!ph.isFree({ min: { x: x - 0.4, y: y + 0.45, z: z - 0.4 }, max: { x: x + 0.4, y: y + 1.75, z: z + 0.4 } })) continue;
        places++; const at = { x, y, z }, back = ask(at, post);
        if (back === 'way') { reach++; continue; }
        const there = ask(post, at); if (there !== 'way') continue;
        reach++; kinds[back] = (kinds[back] ?? 0) + 1; bad.push(`(${x.toFixed(0)}, ${y.toFixed(1)}, ${z.toFixed(0)})`);
      }
      if (bad.length) out.push(`${m.id} post (${post.x.toFixed(0)}, ${post.y.toFixed(1)}, ${post.z.toFixed(0)}): ${bad.length} places ${JSON.stringify(kinds)}: ${bad.slice(0, 8).join(' ')}`);
    }
    console.log(`[home] ${men} bandits, ${places} places, ${reach} he can walk to or home from; bandits with a place of no return: ${out.length} | took ${((performance.now() - t0) / 1000).toFixed(0)} s`);
    for (const x of out) console.log(`[home] ${x}`);
    expect(men).toBeGreaterThan(0);
  }, 3_000_000);
});
