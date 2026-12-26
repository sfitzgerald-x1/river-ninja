// THE SANMON's SHRINE WITH THE DRILL YARD's 36 BEFORE IT (drillYardBattle.ts): a place to rest before the alarm, and outside the fight after it.
// On the built level (seed 1) with the real player, the real 36 and the barred gates stepping.
import { describe, expect, it } from 'vitest';
import { BarredGates } from '../../../core/barredGates';
import { FIXED_DT, type Actor } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { Rng, type Vec3 } from '../../../core/math';
import { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import { resumePlayer, resumePoint, shrinesOf } from '../../../game/resume';
import type { Player } from '../../../mechanics/player';
import { driveRoute } from '../../../poc/world/routeDriver';
import { buildJourney } from '../../ascent/journey';
import { YARD_DOORSTEP, YARD_GROUP } from './drillYardBattle';

const T = { timeout: 600_000 }, RUNS = 20, STAND = 10, WANDER = 10;
type Foe = Actor & { groupId?: number; notice(ctx: unknown, at: Vec3, why: string): void };
const BUILT = buildJourney(1), POSTS = BUILT.spawns.enemies.filter((e) => e.groupId === YARD_GROUP);
const cp = shrinesOf(BUILT).find((c) => c.id === 22)!, pt = resumePoint(BUILT, cp.id, { pos: cp.pos, yaw: 0 });
const show = (p: Vec3): string => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
const onDoorstep = (p: { x: number; z: number }, in_ = 0): boolean => p.x >= YARD_DOORSTEP.x0 + in_ && p.x <= YARD_DOORSTEP.x1 - in_ && p.z >= 792 + in_ && p.z <= YARD_DOORSTEP.z1 - in_;

function world(at: Vec3, yaw: number) {
  const L = structuredClone(BUILT);
  L.spawns.player = { ...at };
  L.spawns.playerYaw = yaw;
  const sim = new Sim(L, { activation: true }), player = components.createPlayer(sim, L) as unknown as Player;
  const gates = new BarredGates(sim, { opened: [1, 11], warn: () => undefined });
  components.spawnSome(sim, L, L.spawns.enemies.filter((e) => e.groupId === YARD_GROUP));
  const raw = sim.step.bind(sim);
  sim.step = (input, dt) => { const c = raw(input, dt); player.health.hp = player.health.max; gates.step(); return c; };
  const still = () => {
    const i = emptyInput(), y = player.view().yaw, p = player.pos;
    i.cameraYaw = y;
    i.cameraPos = { x: p.x - 5 * Math.sin(y), y: p.y + 2.2, z: p.z - 5 * Math.cos(y) };
    i.aimDir = { x: Math.sin(y), y: 0, z: Math.cos(y) };
    return i;
  };
  const wait = (s: number, until?: () => boolean): boolean => { for (let n = Math.round(s / FIXED_DT); n > 0 && !until?.(); n--) sim.step(still(), FIXED_DT); return until?.() ?? true; };
  const foes = (): Foe[] => (sim.actors as unknown as Foe[]).filter((a) => a.groupId === YARD_GROUP && a.hp() > 0);
  return { sim, player, gates, wait, foes, ctx: () => sim.context(emptyInput(), FIXED_DT) };
}

describe('the sanmon’s shrine before the drill yard’s 36', () => {
  /** 20 runs: he comes back there, stands 10 s and wanders 10 s; who noticed him, and how far he got */
  const rest = (inside: boolean): { bad: string[]; south: number } => {
    const bad: string[] = [];
    let south = -Infinity;
    for (let n = 0; n < RUNS; n++) {
      const w = world(cp.pos, pt.yaw), rng = new Rng(0x5e17 + n * 977), seen = () => w.foes().filter((a) => a.awareness() !== 'unaware');
      expect(w.foes().length).toBe(36);
      w.wait(0.5 + n * 0.45);
      resumePlayer(w.player, cp.pos, w.ctx());
      const t0 = w.sim.time;
      w.wait(STAND, () => seen().length > 0);
      while (!seen().length && w.sim.time - t0 < STAND + WANDER) {
        const a = rng.next() * 2 * Math.PI, d = 3 * Math.sqrt(rng.next()), q = { x: cp.pos.x + d * Math.sin(a), z: cp.pos.z + d * Math.cos(a) };
        if (inside && !onDoorstep(q, 0.3)) { w.wait(FIXED_DT); continue; }
        driveRoute(w.sim, w.player, [{ x: w.player.pos.x, z: w.player.pos.z }, q], { legTimeout: 1.5, arrive: 0.4, onStep: () => { south = Math.max(south, w.player.pos.z); return seen().length ? 'seen' : null; } });
      }
      if (seen().length) bad.push(`run ${n}: ${(w.sim.time - t0).toFixed(1)} s in, he at ${show(w.player.pos)}, by ${seen().map((a) => a.id).join(', ')}`);
    }
    return { bad, south };
  };

  it('a rest: nobody of the 36 notices him, standing 10 s and wandering 3 m round it, 20 of 20; on the doorstep and a metre past it', T, () => {
    const step = rest(true), full = rest(false);
    console.log(`YARD REST on the doorstep: ${RUNS - step.bad.length} of ${RUNS} unnoticed, south to z ${step.south.toFixed(1)}; the whole 3 m round the shrine: ${RUNS - full.bad.length} of ${RUNS}, to z ${full.south.toFixed(1)}${full.bad.length ? ` | ${full.bad.slice(0, 4).join(' | ')}` : ''}`);
    expect(step.bad, 'on the doorstep').toEqual([]);
    expect(full.bad, 'the whole 3 m').toEqual([]);
    expect(full.south, 'he does get onto the yard’s edge').toBeGreaterThan(YARD_DOORSTEP.z1);
  });

  it('he comes in at a run, through the sanmon to the shrine, and stops: nobody of the 36 notices him, 20 of 20 (a sprint is printed, not judged)', T, () => {
    const told: Record<string, string[]> = { run: [], sprint: [] }, low = new Sim(structuredClone(BUILT)).physics.groundHeight(28, 781, cp.pos.y + 1).y;
    for (const how of ['run', 'sprint']) for (let n = 0; n < RUNS; n++) {
      const w = world({ x: 28, y: low + 0.02, z: 781 }, 0), seen = () => w.foes().filter((a) => a.awareness() !== 'unaware');
      w.wait(0.5 + n * 0.45);
      const before = seen().length, step = w.sim.step.bind(w.sim);
      let top = 0;
      w.sim.step = (given, dt) => { const i = given ?? emptyInput(), c = step(how === 'sprint' ? { ...i, down: { ...i.down, sprint: true }, held: { ...i.held, sprint: 1 } } : i, dt); top = Math.max(top, Math.hypot(w.player.vel.x, w.player.vel.z)); return c; };
      const r = driveRoute(w.sim, w.player, [{ x: 28, z: 781 }, { x: 28, z: 789 }, { x: 29 + (n % 4) * 0.5, z: 796.5 }], { legTimeout: 8, arrive: 0.5, onStep: () => (seen().length ? 'seen' : null) });
      if (!seen().length) w.wait(3, () => seen().length > 0);
      if (before) told[how].push(`run ${n}: ${before} awake before he sets off`);
      if (seen().length) told[how].push(`run ${n}: he at ${show(w.player.pos)}, by ${seen().map((a) => `${a.id} ${Math.hypot(a.pos.x - w.player.pos.x, a.pos.z - w.player.pos.z).toFixed(1)} m off`).slice(0, 3).join(', ')}`);
      else if (r.failure) told[how].push(`run ${n}: he does not get there: ${r.failure}`);
      if (n === 0) console.log(`YARD RUN-IN ${how}: up to ${top.toFixed(1)} m/s`);
    }
    for (const how of ['run', 'sprint']) console.log(`YARD RUN-IN ${how}: ${RUNS - told[how].length} of ${RUNS} unnoticed${told[how].length ? ` | ${told[how].slice(0, 4).join(' | ')}` : ''}`);
    expect(told.run).toEqual([]);
  });

  it('after the alarm, on the doorstep: nobody begins anything at him, and once his 10 s outside are up the yard goes back to its posts', T, () => {
    const lines: string[] = [], bad: string[] = [];
    for (const at of [{ x: 30, z: 797 }, { x: 24.8, z: 798.4 }, { x: 32.4, z: 798.4 }, { x: 28, z: 793 }]) {
      const y = new Sim(structuredClone(BUILT)).physics.groundHeight(28, 804, cp.pos.y + 1).y, w = world({ x: 28, y: y + 0.02, z: 804 }, 0);
      const begun: { t: number; id: number }[] = [];
      w.sim.events.on('enemyTelegraph', (e) => void begun.push({ t: w.sim.time, id: e.enemyId }));
      w.wait(0.5);
      for (const a of w.foes()) a.notice(w.ctx(), { ...w.player.pos }, 'group');
      const fought = w.wait(20, () => begun.length > 2), before = begun.length, floor = w.sim.physics.groundHeight(at.x, at.z, cp.pos.y + 1).y;
      if (!fought) bad.push(`${show({ ...at, y: floor })}: no fight before it (${before} warnings in 20 s)`);
      w.player.respawn({ x: at.x, y: floor + 0.02, z: at.z }, w.ctx());
      const t0 = w.sim.time;
      let off = 0;
      for (let k = 0; k < 9.5 / FIXED_DT; k++) {
        w.wait(FIXED_DT);
        if (!onDoorstep(w.player.pos)) { off++; w.player.respawn({ x: at.x, y: floor + 0.02, z: at.z }, w.ctx()); } // (what was already in the air may knock him off it)
      }
      const there = begun.slice(before);
      for (const q of there.slice(0, 4)) bad.push(`${show({ ...at, y: floor })}: ${q.id} (${POSTS.find((e) => e.id === q.id)?.class}) begins ${(q.t - t0).toFixed(1)} s after he stands there`);
      // (put back on his spot each step, so that a chase cannot carry him in again)
      const home = () => w.foes().every((a) => a.awareness() === 'unaware' && Math.hypot(a.pos.x - POSTS.find((e) => e.id === a.id)!.pos.x, a.pos.z - POSTS.find((e) => e.id === a.id)!.pos.z) < 1);
      const back = w.wait(60, home);
      if (!back) bad.push(`${show({ ...at, y: floor })}: a minute later not at their posts: ${w.foes().filter((a) => a.awareness() !== 'unaware').map((a) => `${a.id} ${a.awareness()}`).slice(0, 5).join(', ') || 'all unaware, some away'}`);
      lines.push(`${show({ ...at, y: floor })}: ${before} warnings in the yard, ${there.length} on the doorstep in 9.5 s, knocked off it ${off} times, ${back ? `all home ${(w.sim.time - t0).toFixed(1)} s after he left` : 'NOT home'}`);
    }
    for (const l of lines) console.log(`YARD DOORSTEP ${l}`);
    expect(bad).toEqual([]);
  });
});
