// THE BANDIT KING ABOVE A PLAYER HE CANNOT SEE: the player stands in the river under his fort's east wall, 3 m below the court. He leaps and throws at a target below him, but the wall is
// in the way of both, and he used to stand behind it for as long as the player stayed. He takes his planner's way out to him instead.
import { describe, expect, it } from 'vitest';
import { GateController } from '../../core/gates';
import { scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { setupReal } from './kingkit';

const level = buildJourney(1);
const spawn = level.spawns.enemies.find((e) => e.boss === 'banditKing')!;

function play(player: [number, number], from: [number, number]) {
  const w = setupReal([{ ...spawn }], { x: 0, y: spawn.pos.y, z: -148 }, structuredClone(level), 0, { henchmen: false, check: false });
  const p = w.player, k = w.king(), gates = new GateController(w.sim, { swing: true });
  const on = (x: number, z: number): Vec3 => ({ x, y: w.sim.physics.groundHeight(x, z, 6.6).y + 0.01, z });
  const step = (at: Vec3) => {
    Object.assign(p.pos, at);
    Object.assign(p.vel, { x: 0, y: 0, z: 0 });
    p.health.hp = p.health.max;
    gates.step();
    w.step(scriptedInput([], [], [], 0));
  };
  const free = () => ['approach', 'hold'].includes(k.currentState());
  // he fights in his court first; as soon as he is on foot he is put on his place
  const court = on(0, -148);
  for (let i = 0; i < 180 || (i < 660 && !free()); i++) step(court);
  Object.assign(k.pos, on(...from));
  Object.assign(k.vel, { x: 0, y: 0, z: 0 });
  let hits = 0, still = 0, longest = 0, at = { ...k.pos };
  w.sim.events.on('hit', (e) => {
    if (e.targetId === p.id && e.attackerId === k.id) hits++;
  });
  const place = on(...player);
  for (let i = 0; i < 25 * 60; i++) {
    step(place);
    if (!free() || Math.hypot(k.pos.x - at.x, k.pos.z - at.z) >= 0.5) {
      at = { ...k.pos };
      still = 0;
    } else longest = Math.max(longest, ++still / 60);
  }
  return { hits, longest, below: on(...from).y - place.y };
}

describe('the Bandit King in his court, the player in the river under the east wall', () => {
  it.each([
    [[20, -124], [8, -130]],
    [[24, -124], [8, -130]],
  ] as [[number, number], [number, number]][])('the player at %j, he from %j: he does not stand behind the wall, and he hits him', (player, from) => {
    const r = play(player, from);
    expect(r.below, 'the player is below him by more than he drops').toBeGreaterThan(1.6);
    expect(r.longest, 's he stood still on foot').toBeLessThan(10);
    expect(r.hits, 'his hits in 25 s').toBeGreaterThan(0);
  }, 120_000);
});
