// THE WATCHTOWER CAMP IN THE HOLLOW with its real enemies: whoever keeps to the path is left alone; the bandits, and he, walk up her stair and
// down again; three shurikens from the clearing bring her down; nobody rests on her roof; and the shelf behind her, which leads past the Bandit
// King, stays out of reach. How the camp stands on every seed: sakuraMaze.built.test.ts.
import { describe, expect, it } from 'vitest';
import type { Action, Actor, InputState } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput, scriptedInput } from '../core/input';
import { Rng, yawOf, type Vec3 } from '../core/math';
import { Sim } from '../core/sim';
import { BANDIT_AI } from '../mechanics/bandit/bandit';
import { GroundPlanner } from '../mechanics/bandit/groundPath';
import { createPlayer } from '../mechanics/player';
import { inp } from '../mechanics/player/testkit';
import { chestOf } from '../mechanics/shared/targeting';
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

  it('passing by on the path, at any pace, he is no business of hers', () => {
    const near = (x: number, z: number) => trail.reduce((b, p, i) => (Math.hypot(p[0] - x, p[1] - z) < Math.hypot(trail[b][0] - x, trail[b][1] - z) ? i : b), 0);
    const from = near(63.5, -96), to = near(41.5, -95), bad: string[] = [];
    for (const kind of ['walking', 'running', 'sprinting', 'running and jumping'] as const) {
      const woke: Record<string, number> = {};
      let [arrived, draws] = [0, 0];
      for (let n = 0; n < 20; n++) {
        const rng = new Rng(9001 + n), sim = new Sim(level), side = rng.range(-1, 1), [x0, z0] = trail[from], roused = new Set<string>(), phase = rng.range(0, 1.2);
        const p = createPlayer({ spawn: ground(x0 + side, z0 + rng.range(-1, 1)), yaw: 0 });
        sim.add(p);
        spawn(sim, [ARCHER, ...BANDITS]);
        sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === ARCHER) draws++; });
        let k = from + 1, t = 0;
        for (; t < 60 && k < to; t += FIXED_DT) {
          while (k < to && Math.hypot(trail[k][0] - p.pos.x, trail[k][1] - p.pos.z) < 2) k++;
          const yaw = Math.atan2(trail[k][0] - p.pos.x, trail[k][1] - p.pos.z), beat = (t + phase) % 1.2, leaps = kind === 'running and jumping';
          sim.step(inp({
            yaw,
            down: ['forward', ...(kind === 'sprinting' ? ['sprint' as Action] : []), ...(leaps && beat < 0.25 ? ['jump' as Action] : [])],
            pressed: leaps && beat < FIXED_DT ? ['jump'] : [],
            ...(kind === 'walking' ? { move: { x: 0, y: 0.45 } } : {}), // (the stick half way: MOVE.walkSpeed)
          }), FIXED_DT);
          for (const id of [ARCHER, ...BANDITS]) { const a = foe(sim, id).awareness(); if (a !== 'unaware') roused.add(`${id} ${a}`); }
        }
        if (k >= to) arrived++;
        for (const r of roused) woke[r] = (woke[r] ?? 0) + 1;
      }
      console.log(`WATCH passing by, ${kind}: arrived ${arrived}/20; woke ${Object.entries(woke).map(([w, n]) => `${w} in ${n}`).join(', ') || 'nobody'}; her draws ${draws}`);
      if (arrived < 20) bad.push(`${kind}: arrived ${arrived}`);
      if (draws) bad.push(`${kind}: she drew ${draws} times`);
      if (woke[`${ARCHER} alert`]) bad.push(`${kind}: she was alerted in ${woke[`${ARCHER} alert`]}`);
    }
    expect(bad).toEqual([]);
  }, 600_000);

  it('the planner finds a way on foot from the fire to the middle of the floor', () => {
    const body = foe((() => { const sim = new Sim(level); spawn(sim, BANDITS); return sim; })(), BANDITS[0]).bounds();
    const way = new GroundPlanner(physics, (body.max.x - body.min.x) / 2, body.max.y - body.min.y, BANDIT_AI.maxDrop).path(fire, mid, 0.5);
    console.log(`WATCH the planner: ${Array.isArray(way) ? way.map((q) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`).join(' ') : JSON.stringify(way)}`);
    expect(Array.isArray(way), 'a whole route').toBe(true);
    expect(Math.abs((way as Vec3[])[(way as Vec3[]).length - 1].y - mid.y)).toBeLessThan(0.5);
  }, 120_000);

  it('the tower is no perch: each bandit by himself walks up to him and strikes, and down again to him at the fire; both together too', () => {
    // (he can be hit, and is healed every step: nobody strikes at a man he cannot hurt. Of two, one strikes and the other waits his turn on the stair)
    const [cx, cz] = S.clearings.hollow, bad: string[] = [];
    for (const who of [[2507], [2508], [2507, 2508]]) {
      let [up, down, first] = [0, 0, 0];
      for (let n = 0; n < 20; n++) {
        const rng = new Rng(4001 + n), sim = new Sim(level), p = createPlayer({ spawn: { ...mid, y: mid.y + 0.01 }, yaw: 0 }) as unknown as Held, struck = new Set<number>(), low = new Set<number>();
        sim.add(p as never);
        spawn(sim, who);
        let where: 'floor' | 'fire' = 'floor', t = 0;
        sim.events.on('hit', (e) => { if (e.targetId === p.id) (where === 'floor' ? struck : low).add(e.attackerId); });
        const men = who.map((id) => foe(sim, id)), step = (at: Vec3) => { hold(p, at); p.health.invuln = 0; sim.step(emptyInput(), FIXED_DT); };
        step(mid);
        // (each to a place of his own on the open ground of the clearing)
        for (const m of men) for (let tries = 0; tries < 200; tries++) {
          const a = rng.range(0, Math.PI * 2), r = rng.range(1, 7), at = ground(cx + Math.sin(a) * r, cz + Math.cos(a) * r);
          if (!sim.physics.isFree({ min: { x: at.x - 0.5, y: at.y + 0.4, z: at.z - 0.5 }, max: { x: at.x + 0.5, y: at.y + 2, z: at.z + 0.5 } })) continue;
          Object.assign(m.pos, at);
          break;
        }
        const from = men.map((m) => `(${m.pos.x.toFixed(1)}, ${m.pos.z.toFixed(1)})`).join(' ');
        for (const m of men) m.notice(sim.context(emptyInput(), FIXED_DT), { ...p.pos }, 'group');
        for (; t < 25 && !struck.size; t += FIXED_DT) step(mid);
        const at = men.map((m) => `(${m.pos.x.toFixed(1)}, ${m.pos.y.toFixed(1)}, ${m.pos.z.toFixed(1)})`).join(' ');
        if (struck.size) { up++; first += t; } else bad.push(`${who.join(' and ')}, run ${n}: from ${from}, stands at ${at}`);
        where = 'fire';
        // (beside the fire, not in it)
        for (let u = 0; u < 25 && !low.size; u += FIXED_DT) step(ground(fire.x + 1.6, fire.z - 0.4));
        if (low.size) down++; else bad.push(`${who.join(' and ')}, run ${n}: not down again, at ${men.map((m) => `(${m.pos.x.toFixed(1)}, ${m.pos.y.toFixed(1)}, ${m.pos.z.toFixed(1)})`).join(' ')}`);
      }
      console.log(`WATCH the bandits, ${who.join(' and ')}: struck him on the floor in ${up}/20, after ${(first / Math.max(1, up)).toFixed(1)} s on average; at the fire again in ${down}/20`);
    }
    expect(bad).toEqual([]);
  }, 900_000);

  it('he walks up her stair to her, without a jump', () => {
    const sim = new Sim(level), z = (K.stair.z0 + K.stair.z1) / 2, p = createPlayer({ spawn: ground(K.stair.x0 - 1, z), yaw: Math.PI / 2 }) as unknown as Held;
    sim.add(p as never);
    spawn(sim, [ARCHER]);
    let t = 0, up = false;
    for (; t < 8 && !up; t += FIXED_DT) {
      p.health.hp = p.health.max;
      sim.step(inp({ yaw: Math.PI / 2, down: ['forward'] }), FIXED_DT);
      up = Math.abs(p.pos.y - mid.y) < 0.1 && Math.hypot(p.pos.x - mid.x, p.pos.z - mid.z) < 1.8;
    }
    console.log(`WATCH the stair on foot: ${up ? `up in ${t.toFixed(1)} s` : `stuck at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`}`);
    expect(up).toBe(true);
  }, 120_000);

  it('three shurikens from the open ground of the clearing kill her, from most places on it', () => {
    // (thrown through his own input with the game's kit, along the camera's line as the combat tests aim. Not from right under the stair, whose edge
    // is then in the way; and here and there one of the tower's posts is)
    const [cx, cz, r] = S.clearings.hollow, fail: string[] = [];
    let n = 0;
    for (let x = cx - r; x <= cx + r; x += 1.5) for (let z = cz - r; z <= K.stair.z0 - 1.5; z += 1.5) {
      if (Math.hypot(x - cx, z - cz) > r - 0.6 || !physics.isFree({ min: { x: x - 0.4, y: h(x, z) + 0.4, z: z - 0.4 }, max: { x: x + 0.4, y: h(x, z) + 1.8, z: z + 0.4 } })) continue;
      const at = ground(x, z), sim = new Sim(level);
      const p = components.createPlayer(sim, { ...level, spawns: { ...level.spawns, player: at, playerYaw: 0 } }) as unknown as Held;
      spawn(sim, [ARCHER]);
      const she = foe(sim, ARCHER), aim = (press: Action[]): InputState => {
        const f = chestOf(p), q = chestOf(she), d = { x: q.x - f.x, y: q.y - f.y, z: q.z - f.z }, l = Math.hypot(d.x, d.y, d.z), u = { x: d.x / l, y: d.y / l, z: d.z / l }, i = scriptedInput([], press, [], yawOf(u));
        i.cameraPos = { x: f.x - u.x * 0.5, y: f.y - u.y * 0.5, z: f.z - u.z * 0.5 }; i.aimDir = u; i.cameraPitch = Math.asin(u.y);
        return i;
      };
      let [thrown, hits] = [0, 0];
      sim.events.on('hit', (e) => { if (e.targetId === ARCHER) hits++; });
      for (let i = 0; i < 20; i++) { hold(p, at); sim.step(aim([]), FIXED_DT); }
      for (let i = 0; i < secs(4) && she.alive(); i++) {
        const now = i % secs(0.6) === 0 && thrown < 3;
        if (now) thrown++;
        hold(p, at);
        sim.step(aim(now ? ['throw'] : []), FIXED_DT);
      }
      n++;
      if (she.alive()) fail.push(`(${x.toFixed(1)}, ${z.toFixed(1)}) ${hits} hits`);
    }
    console.log(`WATCH shurikens: three bring her down from ${n - fail.length} of ${n} places; not from ${fail.join(', ') || 'none'}`);
    expect(n).toBeGreaterThan(12);
    expect((n - fail.length) / n).toBeGreaterThanOrEqual(0.7);
  }, 300_000);

  it('nobody rests on her roof: set down on it at 13 places, he is off it within 3 s', () => {
    const rests: string[] = [], low = Math.min(...roof.map((b) => b.max.y));
    for (let k = 0; k < 13; k++) {
      // (the middle, then two rings of six out to the edges)
      const r = k === 0 ? 0 : k < 7 ? 0.7 : 1.4, a = k * 1.047, x = mid.x + Math.max(-1.45, Math.min(1.45, Math.sin(a) * r)), z = mid.z + Math.cos(a) * r, sim = new Sim(level);
      const top = Math.max(...roof.filter((b) => x >= b.min.x && x <= b.max.x).map((b) => b.max.y)), p = createPlayer({ spawn: { x, y: top + 0.05, z }, yaw: a });
      sim.add(p);
      for (let i = 0; i < secs(3); i++) sim.step(emptyInput(), FIXED_DT);
      if (p.pos.y > low - 0.6) rests.push(`from (${x.toFixed(1)}, ${z.toFixed(1)}): at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`);
    }
    expect(rests).toEqual([]);
  }, 120_000);

  it('from the tower nobody gets up to the shelf behind it, which leads past the Bandit King', () => {
    const edge = (x: number) => h(x, -60), hows = ['running jump', 'sprinting jump', 'double jump', 'wall kicks', 'off her head'] as const, best = new Map<string, number>();
    let [high, least, worst] = [-Infinity, Infinity, ''];
    for (let n = 0; n < 300; n++) {
      const rng = new Rng(7001 + n), how = hows[n % hows.length], off = Math.floor(n / hows.length) % 2 === 1, sim = new Sim(level); // (`off`: he starts with a touch of the roof)
      const x = rng.range(floor.min.x + 0.4, floor.max.x - 0.4), z = off ? rng.range(floor.min.z + 0.4, floor.max.z - 0.1) : rng.range(floor.min.z + 0.4, floor.min.z + 0.9);
      const y = off ? Math.max(...roof.filter((b) => x >= b.min.x && x <= b.max.x).map((b) => b.max.y)) + 0.05 : mid.y + 0.01;
      const north = rng.range(-0.6, 0.6), p = createPlayer({ spawn: { x, y, z }, yaw: north }) as unknown as Held, first = off ? rng.range(0, 0.15) : rng.range(0.05, 0.4), second = first + rng.range(0.2, 0.55), beat = rng.range(0.16, 0.34);
      sim.add(p as never);
      spawn(sim, [ARCHER]);
      const presses = how === 'running jump' || how === 'sprinting jump' ? [first] : how === 'double jump' ? [first, second] : Array.from({ length: 14 }, (_, k) => first + k * beat);
      for (let i = 0; i < secs(4); i++) {
        const t = i * FIXED_DT, pressed = presses.some((q) => Math.round(q / FIXED_DT) === i), held = presses.some((q) => t >= q && t < q + 0.3), she = foe(sim, ARCHER);
        // (kicks: against the rock and back at the tower by turns; off her head: over her first, then north)
        const yaw = how === 'wall kicks' && t > second && Math.floor((t - second) / (beat * 2)) % 2 ? north + Math.PI : how === 'off her head' && t < second ? Math.atan2(she.pos.x - p.pos.x, she.pos.z - p.pos.z) : north;
        p.health.hp = p.health.max;
        sim.step(inp({ yaw, down: ['forward', ...(how !== 'running jump' ? ['sprint' as Action] : []), ...(held ? ['jump' as Action] : [])], pressed: pressed ? ['jump'] : [] }), FIXED_DT);
        if (Math.abs(p.pos.x - mid.x) > 10 || p.pos.z < floor.min.z - 3) continue; // (he has left the tower for the clearing)
        best.set(how, Math.max(best.get(how) ?? -Infinity, p.pos.y));
        high = Math.max(high, p.pos.y);
        const under = edge(p.pos.x) - p.pos.y;
        if (under < least) (least = under), (worst = `${how}${off ? ' off the roof' : ''}, try ${n}, at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`);
      }
    }
    console.log(`WATCH the shelf: highest feet y ${high.toFixed(2)} (${[...best].map(([k, v]) => `${k} ${v.toFixed(2)}`).join(', ')}), roof ${Math.max(...roof.map((b) => b.max.y)).toFixed(2)}, shelf's edge over the tower ${edge(mid.x).toFixed(2)}; nearest to it ${least.toFixed(2)} m under: ${worst}`);
    expect(least, worst).toBeGreaterThanOrEqual(1);
  }, 900_000);
});
