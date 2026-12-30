import { expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { dist3, lerp3, norm3, sub3, yawOf } from '../../core/math';
import { Sim } from '../../core/sim';
import { HeartBattles } from '../../game/battles';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { WATCH_V2, watchV2Flights } from '../../world/journey/watchV2';
import type { Player } from '../player';
import { NinjaActor, prepareNav } from './index';

it('the Watch: the player standing on the last walk link gets a sword fight, not a retreat to throw', () => {
  const level = buildJourney(1);
  level.spawns.enemies = level.spawns.enemies.filter(s => s.groupId === 245 && s.class === 'blade');
  level.battles = level.battles!.filter(b => b.groupId === 245);
  level.barredGates = [];
  // First flight, tread 13, 0.8 m toward the rail. Start beside the guard to raise the alarm.
  const tread = watchV2Flights()[0].steps[13], dx = tread.x - WATCH_V2.x, dz = tread.z - WATCH_V2.z;
  const out = 0.8 / Math.hypot(dx, dz), x = tread.x + dx * out, z = tread.z + dz * out;
  const sim = new Sim(level), dt = FIXED_DT;
  const spot = { x, y: sim.physics.groundHeight(x, z, tread.y + 0.6).y + 0.02, z };
  level.spawns.player = spot;
  const battles = new HeartBattles(level, null, { sim, spawn: s => components.spawnSome(sim, level, s) });
  const p = components.createPlayer(sim, level) as Player;
  components.spawnEnemies(sim, level);
  prepareNav(sim.physics);
  const red = sim.actors.find(a => a.id === 2150) as NinjaActor;
  const start = { ...red.pos, x: red.pos.x - 3 };
  const floor = { ...spot, y: spot.y - 0.02 };
  let swords = 0, stars = 0, hits = 0, unreachable = false, last = 0, quiet = 0;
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
  for (let n = 0; n < 45 / dt; n++) {
    const at = n < 40 ? start : spot, input = emptyInput();
    if (n === 5) for (const a of sim.actors) if (a instanceof NinjaActor) a.notice(sim.context(input, dt), at, 'group');
    input.cameraYaw = yawOf(sub3(red.pos, at));
    const pivot = { ...at, y: at.y + 1.5 };
    const want = { x: at.x - Math.sin(input.cameraYaw) * 4, y: at.y + 2.4, z: at.z - Math.cos(input.cameraYaw) * 4 };
    const wall = sim.physics.raycast(pivot, want), t = wall ? Math.max(0.1, wall.t - 0.1) : 1;
    input.cameraPos = lerp3(pivot, want, t);
    input.aimDir = norm3(sub3({ ...red.pos, y: red.pos.y + 0.9 }, input.cameraPos));
    input.fovY = Math.PI / 3;
    input.aspect = 16 / 9;
    p.health.hp = p.maxHp();
    // Let his feet settle naturally. Put him back only if a blow displaces him from the spot.
    if (n <= 41 || dist3(p.pos, floor) > 0.3) {
      Object.assign(p.pos, n < 41 ? at : floor);
      Object.assign(p.vel, { x: 0, y: 0, z: 0 });
    }
    sim.step(input, dt);
    battles.step(sim.context(input, dt));
    if (red.debug().unreachable) unreachable = true;
  }
  expect({ stars, unreachable }).toEqual({ stars: 0, unreachable: false });
  expect(swords).toBeGreaterThanOrEqual(18);
  expect(Math.max(quiet, sim.time - last)).toBeLessThan(10);
  expect(hits).toBeGreaterThanOrEqual(swords - 1);
}, 600_000);
