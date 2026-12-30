import { expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { dist3, distXZ, lerp3, norm3, sub3, yawOf } from '../../core/math';
import { Sim } from '../../core/sim';
import { HeartBattles } from '../../game/battles';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { WATCH_V2, watchV2Flights } from '../../world/journey/watchV2';
import type { Player } from '../player';
import { NinjaActor, prepareNav } from './index';

// Real Watch, reds only. Let the player settle on the tread rather than pinning him in the air.
function stand(world: Level, flight: number, step: number, walk = false) {
  const level = { ...world, spawns: structuredClone(world.spawns), battles: structuredClone(world.battles) };
  const tread = watchV2Flights()[flight - 1].steps[step], dx = tread.x - WATCH_V2.x, dz = tread.z - WATCH_V2.z;
  const out = step === 13 ? 0.8 / Math.hypot(dx, dz) : 0, x = tread.x + dx * out, z = tread.z + dz * out;
  const sim = new Sim(level), dt = FIXED_DT;
  const floor = { x, y: sim.physics.groundHeight(x, z, tread.y + 0.6).y, z };
  const spot = level.spawns.player = { ...floor, y: floor.y + 0.02 };
  const battles = new HeartBattles(level, null, { sim, spawn: s => components.spawnSome(sim, level, s) });
  const p = components.createPlayer(sim, level) as Player;
  components.spawnEnemies(sim, level);
  prepareNav(sim.physics);
  const reds = sim.actors.filter((a): a is NinjaActor => a instanceof NinjaActor);
  const red = reds.find(a => a.id === (step === 1 ? 2150 : 2149 + flight))!;
  const start = { ...reds[0].pos, x: reds[0].pos.x - 3 };
  let swords = 0, stars = 0, hits = 0, unreachable = false, last = 0, quiet = 0, followed = false;
  sim.events.on('enemyTelegraph', e => {
    if (e.enemyId !== red.id) return;
    if (e.kind === 'slash') {
      swords++;
      quiet = Math.max(quiet, sim.time - last);
      last = sim.time;
    }
    if (e.kind === 'throw') stars++;
  });
  sim.events.on('hit', e => { if (e.attackerId === red.id && e.kind === 'enemySlash') hits++; });
  for (let n = 0; n < (walk ? 27 : 45) / dt; n++) {
    const at = n < 40 ? start : spot, input = emptyInput();
    if (n === 5) for (const a of reds) a.notice(sim.context(input, dt), at, 'group');
    input.cameraYaw = yawOf(sub3(red.pos, at));
    const pivot = { ...at, y: at.y + 1.5 };
    const want = { x: at.x - Math.sin(input.cameraYaw) * 4, y: at.y + 2.4, z: at.z - Math.cos(input.cameraYaw) * 4 };
    const wall = sim.physics.raycast(pivot, want), t = wall ? Math.max(0.1, wall.t - 0.1) : 1;
    input.cameraPos = lerp3(pivot, want, t);
    input.aimDir = norm3(sub3({ ...red.pos, y: red.pos.y + 0.9 }, input.cameraPos));
    input.fovY = Math.PI / 3;
    input.aspect = 16 / 9;
    p.health.hp = p.maxHp();
    // At 20 s walk three metres up to the first landing, still on the same guard's ground.
    if (walk && n >= 20 / dt) {
      floor.z = z - Math.min(3, (n * dt - 20) * 3);
      floor.y = sim.physics.groundHeight(x, floor.z, spot.y + 1).y;
    }
    if (n <= 41 || dist3(p.pos, floor) > 0.3) {
      Object.assign(p.pos, n < 41 ? at : floor);
      Object.assign(p.vel, { x: 0, y: 0, z: 0 });
    }
    sim.step(input, dt);
    battles.step(sim.context(input, dt));
    if (red.debug().unreachable) unreachable = true;
    if (walk && n >= 21 / dt && distXZ(red.pos, floor) < 1.5) followed = true;
  }
  const result = { flight, step, walk, swords, stars, hits, unreachable, last, gap: Math.max(quiet, sim.time - last), followed };
  console.log('Watch stair', JSON.stringify(result));
  return result;
}

it('Watch rail: the player occupying a walk link gets a sword fight; leaving it restores pursuit', () => {
  const world = buildJourney(1);
  world.spawns.enemies = world.spawns.enemies.filter(s => s.groupId === 245 && s.class === 'blade');
  world.battles = world.battles!.filter(b => b.groupId === 245);
  world.barredGates = [];
  for (const [flight, step, min] of [[1, 13, 18], [2, 13, 18], [3, 13, 18], [2, 1, 16]]) {
    const result = stand(world, flight, step);
    expect.soft(result.swords).toBeGreaterThanOrEqual(min);
    expect.soft(result).toMatchObject({ stars: 0, unreachable: false });
    expect.soft(result.gap).toBeLessThan(10);
    expect.soft(result.hits).toBeGreaterThanOrEqual(result.swords - 1);
  }
  const moving = stand(world, 1, 13, true);
  expect(moving.followed).toBe(true);
  expect(moving.last).toBeGreaterThan(21);
}, 600_000);
