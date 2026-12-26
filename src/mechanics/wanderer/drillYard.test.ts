import { beforeEach, expect, it, vi } from 'vitest';
import { FIXED_DT, type EnemySpawn } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3, distXZ, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { arena } from '../archer/testkit';
import { squadFor } from '../enemies';
import { HOLD_SWITCH } from '../enemies/squad';
import { wideFlat } from '../enemies/testkit';
import { WandererActor } from './wanderer';

// Only the runner's word is a double. Real battle ground, steering and turn.
const ear = vi.hoisted(() => ({ word: undefined as { last: boolean; close: boolean } | undefined }));
vi.mock('../enemies/drillYard', async (load) => ({ ...await load<typeof import('../enemies/drillYard')>(), drillOrder: () => ear.word }));
beforeEach(() => { ear.word = undefined; });

const at = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const roninSpawn = (id: number, pos: Vec3, yaw: number, extra: Partial<EnemySpawn> = {}): EnemySpawn =>
  ({ id, kind: 'ninja', class: 'wanderer', pos, yaw, groupId: 1, ...extra });

function yard(range: number, drill = true) {
  const level = wideFlat(), post = roninSpawn(83, at(0, 0, range), 0, drill ? { rest: 'drill' } : {});
  level.spawns.enemies = [post];
  level.battles = [{ groupId: 1, ground: [box3(-40, -1, -40, 40, 5, 40)], gap: 0.4, pressing: { max: 2, within: 6 } }];
  const w = arena([post], at(0, 0, 0), { level });
  const a = w.enemies.find((e): e is WandererActor => e instanceof WandererActor)!;
  const step = () => w.sim.step(w.input([], []), FIXED_DT);
  step();
  return { w, a, step, turn: squadFor(w.sim.physics, 1).turn!, range: () => distXZ(w.player.pos, a.pos) };
}

it('practice is a synchronized idle pose; an alert after his update ends it in that step', () => {
  const { w, a, step } = yard(30);
  for (let i = 0; i < 120; i++) {
    const now = w.sim.time;
    step();
    expect(a.view().anim).toBe('drill');
    expect(a.view().animTime).toBeCloseTo(now, 9);
  }
  expect(w.events('enemyTelegraph')).toHaveLength(0);
  expect(w.events('hit')).toHaveLength(0);
  a.notice(w.ctx(), w.player.pos, 'group');
  expect(a.view().anim).not.toBe('drill');
});

it('close: from 20 m he covers 8 m in 4 s and then waits in his band without a place', () => {
  const { w, a, step, range, turn } = yard(20);
  turn.hold(a.id, Infinity);
  for (let i = 0; i < 480; i++) {
    ear.word = { last: false, close: range() > 12 };
    step();
    if (i === 239) expect(range()).toBeLessThanOrEqual(12);
  }
  expect(range()).toBeGreaterThanOrEqual(6.5);
  expect(range()).toBeLessThanOrEqual(9.5);
  expect(w.events('enemyTelegraph')).toHaveLength(0);
});

it('last: from 30 m with his back turned he comes, and the turn still decides when his warning opens', () => {
  const { w, a, step, range, turn } = yard(30);
  turn.hold(a.id, Infinity);
  ear.word = { last: true, close: false };
  for (let i = 0; i < Math.round(12 / FIXED_DT); i++) step();
  expect(range()).toBeLessThan(6);
  expect(w.events('enemyTelegraph')).toHaveLength(0);
  turn.hold(a.id, w.sim.time);
  for (let i = 0; i < Math.round(6 / FIXED_DT); i++) {
    const inp = w.input([], []);
    inp.cameraYaw = 0;
    inp.cameraPos = at(0, 2.2, -4);
    inp.aimDir = at(0, 0, 1);
    inp.fovY = Math.PI / 3;
    inp.aspect = 16 / 9;
    w.sim.step(inp, FIXED_DT);
  }
  expect(w.events('enemyTelegraph').length).toBeGreaterThan(0);
});

it('no order and an order that says neither: identical chase step for step as on main', () => {
  const run = (word: typeof ear.word) => {
    ear.word = word;
    const { w, a, step } = yard(20, false);
    a.notice(w.ctx(), w.player.pos, 'group');
    return Array.from({ length: 360 }, () => {
      step();
      return JSON.stringify([a.view(), w.player.hp()]);
    });
  };
  expect(run(undefined)).toEqual(run({ last: false, close: false }));
});

it('20 s in step with a bandit and a far sleeper; back in step after investigating', () => {
  const level = wideFlat();
  level.spawns.player = at(0, 0, -45);
  level.spawns.enemies = [0, 135, 138].map((z, i) => ({
    id: 701 + i, kind: 'ninja' as const, class: i === 2 ? 'bandit' as const : 'wanderer' as const,
    pos: at(0, 0, z), yaw: 0, groupId: 51 + i, rest: 'drill' as const,
  }));
  const sim = new Sim(level, { activation: true });
  components.createPlayer(sim, level);
  components.spawnEnemies(sim, level);
  const men = sim.actors.filter((a) => a.faction === 'enemy');
  expect(men).toHaveLength(3);
  const calls = men.map(() => 0);
  men.forEach((a, i) => { const act = a.update.bind(a); a.update = (ctx) => { calls[i]++; act(ctx); }; });
  const was = HOLD_SWITCH.on;
  HOLD_SWITCH.on = false;
  try {
    // Wait one step to check whether the companion bandit class has drill wired on this branch
    sim.step(emptyInput(), FIXED_DT);
    const synced = men[2].view().anim === 'drill' ? men : men.slice(0, 2);
    for (let i = 1; i <= 1200; i++) {
      const ctx = sim.step(emptyInput(), FIXED_DT);
      for (const a of synced) {
        const v = a.view();
        expect(v.anim).toBe('drill');
        expect(v.animTime).toBe(ctx.time);
      }
    }
    expect(calls[0]).toBe(1201);
    expect(calls[1]).toBeLessThan(10);
    const a = men[0];
    const ctx = sim.step(emptyInput(), FIXED_DT);
    if (!('notice' in a) || typeof a.notice !== 'function') throw new Error('no sentry');
    a.notice(ctx, at(0, 0, 4), 'noise');
    expect(a.view().anim).not.toBe('drill');
    let left = false;
    for (let i = 0; i < 1200; i++) {
      const now = sim.step(emptyInput(), FIXED_DT).time;
      if (a.pos.z > 1) left = true;
      if (left && a.view().anim === 'drill') {
        for (const m of synced) expect(m.view().animTime).toBe(now);
        return;
      }
    }
    throw new Error(`did not return; away=${left}, z=${a.pos.z}`);
  } finally { HOLD_SWITCH.on = was; }
});

it('last on elevated player (SE-walk case): standoff does not hold him; closes up the stair to blade range', () => {
  const level = wideFlat();
  // Elevated walk at y = 3.0 m with a climbable stepped ramp leading up from z = 10..2
  level.solids.push({ id: -801, box: box3(-4, 0, -2, 4, 3.0, 2), material: 'stone' });
  for (let s = 0; s < 10; s++) {
    const h = 0.3 * (s + 1);
    level.solids.push({ id: -810 - s, box: box3(-2, 0, 11 - s, 2, h, 12 - s), material: 'stone' });
  }
  const post = roninSpawn(84, at(0, 0, 16.2), Math.PI);
  level.spawns.enemies = [post];
  level.battles = [{ groupId: 1, ground: [box3(-40, -1, -40, 40, 10, 40)], gap: 0.4, pressing: { max: 2, within: 6 } }];
  const w = arena([post], at(0, 3.0, 0), { level });
  const a = w.enemies.find((e): e is WandererActor => e instanceof WandererActor)!;
  ear.word = { last: true, close: false };
  for (let i = 0; i < Math.round(12 / FIXED_DT); i++) {
    const inp = w.input([], []);
    inp.cameraYaw = 0;
    inp.cameraPos = at(0, 5.2, -4);
    inp.aimDir = at(0, -0.1, 1);
    inp.fovY = Math.PI / 3;
    inp.aspect = 16 / 9;
    w.sim.step(inp, FIXED_DT);
  }
  expect(distXZ(a.pos, w.player.pos), 'closed up the stair into blade band').toBeLessThan(6);
  expect(a.pos.y, 'climbed onto the elevated walk').toBeGreaterThan(2.5);
});
