/**
 * RETURN (the lead's ruling on the enemies coder's off-post trace, 74d8e601 / 818d7fa3): a bandit that lost him WALKS
 * HOME — straight, by its motor-faithful home route when that stalls, an unstuck step off a perch the planner proves has
 * no way off, a back-off (facing home, retrying on sim time) when there is no way at all — and never sits, hides or
 * re-arms off its post. An ambush group re-arms (hides again, all at once) once every living member is unaware and back
 * at its post (the enemies coder's terms), and an entry into its trigger counts only once the player has left it.
 *
 * Both tests run the real journey (seed 1, the game's activation on) with an invulnerable runner walking the level's
 * paths at 6 m/s. On main: 102 stands for good on barricade #304's edge, patroller 103 "moves" without moving, the
 * 109–111 ambush never hides again.
 */
import { describe, expect, it } from 'vitest';
import type { Actor, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { distXZ, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import * as A from '../../world/ascent';
import { BANDIT_AI, isBandit } from './bandit';

type B = Actor & {
  post: Vec3;
  aware: string;
  lurking: boolean;
  route: Vec3[] | null;
  home: { pauseUntil: number } | null;
  dead: boolean;
};

function journey(): { sim: Sim; L: Level; player: Actor & { health: { invuln: number; hp: number; max: number } }; road: Vec3[] } {
  const L = (A.buildJourney as (s: number) => Level)(1);
  const sim = new Sim(L, { activation: true });
  const player = components.createPlayer(sim, L) as unknown as Actor & { health: { invuln: number; hp: number; max: number } };
  components.spawnEnemies(sim, L);
  const road: Vec3[] = [];
  for (const p of L.paths ?? []) road.push(...p.points);
  return { sim, L, player, road };
}
/** The runner: `speed` m/s along `road` from `pos` toward index `to` (either direction); returns the new pos and index. */
function walk(sim: Sim, player: Actor, road: Vec3[], st: { pos: Vec3; k: number }, to: number, speed: number): void {
  let left = speed * FIXED_DT;
  while (left > 0 && st.k !== to) {
    const n = st.k + (to > st.k ? 1 : -1);
    const t = road[n];
    const d = Math.hypot(t.x - st.pos.x, t.z - st.pos.z);
    if (d <= left) {
      st.pos = { ...t };
      left -= d;
      st.k = n;
    } else {
      st.pos = { x: st.pos.x + ((t.x - st.pos.x) / d) * left, y: st.pos.y + ((t.y - st.pos.y) / d) * left, z: st.pos.z + ((t.z - st.pos.z) / d) * left };
      left = 0;
    }
  }
  Object.assign(player.pos, { x: st.pos.x, y: sim.physics.groundHeight(st.pos.x, st.pos.z, st.pos.y + 2).y, z: st.pos.z });
}
const bandit = (sim: Sim, id: number) => sim.actors.find((a) => a.id === id) as B;

describe('RETURN: a bandit that lost him walks home', () => {
  it('the runner outruns them (journey seed 1): 102 gets off barricade #304 and home; 109–111 home and hidden again; patroller 104 back on its route; no unaware bandit off its post stands still outside its back-off', { timeout: 1_800_000 }, () => {
    const { sim, player, road } = journey();
    const st = { pos: { ...road[0] }, k: 0 };
    const home = new Map<number, number>();
    const wasOff = new Set<number>();
    const lurkAgain = new Map<number, number>();
    const prev = new Map<number, Vec3>();
    const stillFor = new Map<number, number>();
    const stood = new Map<number, string>();
    const steps = 240 * 60;
    for (let i = 0; i < steps; i++) {
      walk(sim, player, road, st, road.length - 1, 6);
      player.health.invuln = 5;
      player.health.hp = player.health.max;
      sim.step(emptyInput(), FIXED_DT);
      const t = sim.time;
      for (const a of sim.actors) {
        if (!isBandit(a) || !a.alive()) continue;
        const b = a as unknown as B;
        // (a patroller's "home" is its route: back within 0.6 m of one of its points)
        const off = b.route ? !b.route.some((q) => distXZ(q, b.pos) <= 0.6) && distXZ(b.pos, b.route[0]) > 10 : distXZ(b.pos, b.post) > 0.4;
        if (off && b.aware !== 'unaware') wasOff.add(b.id);
        if (!off && wasOff.has(b.id) && b.aware === 'unaware' && !home.has(b.id)) home.set(b.id, t);
        if (b.lurking && t > 60 && !lurkAgain.has(b.id)) lurkAgain.set(b.id, t);
        // NEVER "MOVING WITHOUT MOVING": an unaware bandit off its post (a patroller off its route) is never still
        // (< 0.1 m/s) for more than 5 s on end outside its back-off
        const p0 = prev.get(b.id);
        prev.set(b.id, { ...b.pos });
        const onRoute = b.route && b.route.some((q) => distXZ(q, b.pos) <= 0.6);
        const still = !!p0 && distXZ(p0, b.pos) < 0.1 * FIXED_DT && b.aware === 'unaware' && !onRoute && (b.route ? true : distXZ(b.pos, b.post) > 0.4) && !(b.home && t < b.home.pauseUntil);
        const s = still ? (stillFor.get(b.id) ?? 0) + FIXED_DT : 0;
        stillFor.set(b.id, s);
        if (s > 5 && !stood.has(b.id)) stood.set(b.id, `${b.id} still ${s.toFixed(1)} s at (${b.pos.x.toFixed(1)}, ${b.pos.y.toFixed(1)}, ${b.pos.z.toFixed(1)}) t ${t.toFixed(0)}`);
      }
    }
    const where = [101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111].map((id) => {
      const b = bandit(sim, id);
      return `${id}: home ${home.has(id) ? home.get(id)!.toFixed(0) + ' s' : '—'}${b.home && sim.time < b.home.pauseUntil ? ' (back-off)' : ''}, ${distXZ(b.pos, b.post).toFixed(0)} m from its post at (${b.pos.x.toFixed(0)}, ${b.pos.y.toFixed(1)}, ${b.pos.z.toFixed(0)})`;
    });
    console.log(`[return] after 240 s:\n  ${where.join('\n  ')}\n  standing outside a back-off: ${stood.size ? [...stood.values()].join('; ') : 'none'}`);
    expect(home.get(102), '102 home').toBeLessThan(240);
    for (const id of [109, 110, 111]) {
      expect(home.get(id), `${id} home`).toBeLessThan(120);
      expect(lurkAgain.get(id), `${id} hidden again`).toBeLessThan(120);
    }
    expect(home.get(104), '104 back on its route').toBeLessThan(240);
    expect([...stood.values()]).toEqual([]);
  });

  it('the runner who comes back: the 109–111 ambush re-arms once all three are home, and his return into its trigger springs it again — its rise tell first, no strike before ambushNoStrike', { timeout: 1_800_000 }, () => {
    const { sim, L, player, road } = journey();
    const spawn = L.spawns.enemies.find((e) => (e as { id?: number }).id === 109)!;
    const trig = spawn.ambush!;
    let near = 0;
    for (let k = 1; k < road.length; k++) if (distXZ(road[k], trig.at) < distXZ(road[near], trig.at)) near = k;
    // 200 m of road past the trigger
    let past = near;
    for (let acc = 0; past < road.length - 1 && acc < 200; past++) acc += distXZ(road[past], road[past + 1]);
    const ambushes: number[] = [];
    const tells: { id: number; t: number }[] = [];
    sim.events.on('ambush', (e) => {
      if (e.groupId === spawn.groupId) ambushes.push(sim.time);
    });
    sim.events.on('enemyTelegraph', (e) => {
      if ([109, 110, 111].includes(e.enemyId)) tells.push({ id: e.enemyId, t: sim.time });
    });
    const st = { pos: { ...road[0] }, k: 0 };
    const step = () => {
      player.health.invuln = 5;
      player.health.hp = player.health.max;
      sim.step(emptyInput(), FIXED_DT);
    };
    // out: to 200 m past the trigger
    for (let i = 0; i < 300 * 60 && st.k < past; i++) {
      walk(sim, player, road, st, past, 6);
      step();
    }
    expect(ambushes.length, 'the first spring').toBe(1);
    // he waits there until all three are home and hidden again
    let rearmedAt = NaN;
    for (let i = 0; i < 240 * 60; i++) {
      walk(sim, player, road, st, past, 6);
      step();
      if ([109, 110, 111].every((id) => bandit(sim, id).lurking && distXZ(bandit(sim, id).pos, bandit(sim, id).post) <= 0.4)) {
        rearmedAt = sim.time;
        break;
      }
    }
    expect(Number.isFinite(rearmedAt), 'all three hidden again at their posts').toBe(true);
    // back: walking the road toward the trigger, and through it
    const back = Math.max(0, near - 3);
    for (let i = 0; i < 200 * 60 && ambushes.length < 2; i++) {
      walk(sim, player, road, st, back, 6);
      step();
    }
    expect(ambushes.length, 'it springs again').toBe(2);
    const second = ambushes[1];
    for (let i = 0; i < 10 * 60; i++) step();
    const after = tells.filter((q) => q.t >= second);
    console.log(`[return] the runner who comes back: first spring ${ambushes[0].toFixed(2)} s; all three hidden again at ${rearmedAt.toFixed(2)} s; second spring ${second.toFixed(2)} s; first tell after it ${after.length ? (after[0].t - second).toFixed(2) + ' s later' : 'none in 10 s'}`);
    for (const q of after) expect(q.t - second).toBeGreaterThanOrEqual(BANDIT_AI.ambushNoStrike - 1e-9);
  });
});
