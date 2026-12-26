// "Is a body close to me?" (shared/rest.ts bodyNearby) by the note gives the answer that asking everybody gives (NEAR_CHECK throws where it does not).
import { describe, expect, it } from 'vitest';
import type { Actor, SimContext } from '../core/contract';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { prepareNav } from '../mechanics/enemies';
import { bodyNearby, NEAR_CHECK, stir } from '../mechanics/shared/rest';
import { buildJourney } from '../world/ascent';
import { components } from './registry';

const DT = 1 / 60;
const level = buildJourney(1);
it('every test asks twice (nearCheck.setup.ts)', () => expect(NEAR_CHECK.on).toBe(true));

describe('the same answer in the game', () => {
  /** He runs at the nearest enemy and strikes, throws, dodges and jumps by a fixed dice. */
  function fight(x: number, z: number, steps: number): { hits: number; asked: number } {
    const sim = new Sim(level, { activation: true }), he = components.createPlayer(sim, level), told = { hits: 0, asked: 0 };
    components.spawnEnemies(sim, level);
    prepareNav(sim.physics);
    sim.events.on('hit', () => void told.hits++);
    Object.assign(he.pos, { x, z, y: sim.physics.groundHeight(x, z, 200).y });
    let seed = 12345, yaw = 0;
    const dice = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let i = 0; i < steps; i++) {
      let near: Actor | null = null, best = Infinity;
      for (const a of sim.actors) {
        const d = Math.hypot(a.pos.x - he.pos.x, a.pos.z - he.pos.z);
        if (a !== he && a.faction !== he.faction && a.alive() && d < best) [near, best] = [a, d];
      }
      if (near) yaw = Math.atan2(near.pos.x - he.pos.x, near.pos.z - he.pos.z);
      const input = emptyInput(), press = (k: 'attack' | 'throw' | 'dodge' | 'jump', chance: number) => {
        if (dice() < chance) input.pressed[k] = input.down[k] = true;
      };
      if (best < 5) press('attack', 0.12);
      if (best < 25) press('throw', 0.03);
      if (best < 6) press('dodge', 0.03);
      press('jump', 0.02);
      input.move.y = best > 1.6 ? 1 : 0;
      input.cameraYaw = yaw;
      input.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
      input.cameraPos = { x: he.pos.x - Math.sin(yaw) * 5, y: he.pos.y + 2.2, z: he.pos.z - Math.cos(yaw) * 5 };
      sim.step(input, DT);
      if (i % 60 === 0) for (const a of sim.actors) if (a.canSleep) told.asked++;
    }
    return told;
  }
  for (const [name, x, z] of [['the bandits', 53, -260], ['the Watch', 108, 470]] as const)
    it(`a fight with ${name}`, () => {
      const { hits, asked } = fight(x, z, 900);
      expect(hits, 'blows that landed').toBeGreaterThan(3);
      expect(asked).toBeGreaterThan(1000);
    });
});

describe('who may have moved since the note', () => {
  const body = (id: number, x: number, more: Partial<Actor> = {}): Actor =>
    ({ id, kind: 'ninja', faction: 'enemy', pos: { x, y: 0, z: 0 }, vel: { x: 1, y: 0, z: 0 }, yaw: 0, alive: () => true, hp: () => 1, maxHp: () => 1, awareness: () => 'unaware', update: () => {}, bounds: () => ({ min: { x: -0.3, y: 0, z: -0.3 }, max: { x: 0.3, y: 1.7, z: 0.3 } }), ...more }) as unknown as Actor;
  /** One step in which `first` asks (the note is taken), then `mover` acts, then `last` asks: what `last` was told. They stand in a line along `axis`, a sixth between `last` and the fifth. */
  function told(axis: 'x' | 'z', act: (it: Actor, ctx: SimContext, all: Actor[]) => void, fifth = 300): boolean {
    const sim = new Sim(level, { activation: true }), all: Actor[] = [];
    let answer = false;
    sim.add(body(1, 900, { faction: 'player' }));
    all.push(body(2, 0, { canSleep: (c?: SimContext) => (bodyNearby(c!, all[0]), 'hold') }), body(3, 100), body(4, 200, { canSleep: (c?: SimContext) => ((answer = bodyNearby(c!, all[2])), 'hold') }), body(5, fifth, { canSleep: () => 'hold' }));
    all[1].update = (c) => act(all[1], c, all);
    all.push(body(6, 250));
    if (axis === 'z') for (const a of [...sim.actors, ...all]) Object.assign(a.pos, { x: 0, z: a.pos.x });
    for (const a of all) sim.add(a);
    sim.step(emptyInput(), DT);
    return answer;
  }
  describe.each(['x', 'z'] as const)('along %s (the note is in order of z)', (axis) => {
    it('nobody has: nobody is near', () => expect(told(axis, () => {})).toBe(false));
    it('one who has been updated is found where he is now', () => expect(told(axis, (it) => void (it.pos[axis] = 201))).toBe(true));
    it('so is one whom another has moved in his own update, telling nobody', () => expect(told(axis, (_, __, all) => void (all[3].pos[axis] = 199))).toBe(true));
    it('and one who was near and has been taken away is not', () => expect(told(axis, (_, __, all) => void (all[3].pos[axis] = 300), 201)).toBe(false));
  });
  for (const says of [true, false])
    it(`moved inside a canSleep: ${says ? 'found if it says so (stir)' : 'if it does not, the check throws'}`, () => {
      const sim = new Sim(level, { activation: true }), other = body(5, 300, { canSleep: () => 'hold' });
      let answer = false;
      sim.add(body(1, 900, { faction: 'player' }));
      const first = body(2, 0, { canSleep: (c?: SimContext) => (bodyNearby(c!, first), (other.pos.x = 201), says && stir(c!), 'hold') }), last = body(4, 200, { canSleep: (c?: SimContext) => ((answer = bodyNearby(c!, last)), 'hold') });
      for (const a of [first, last, other]) sim.add(a);
      const step = () => sim.step(emptyInput(), DT);
      if (!says) return expect(step).toThrow(/bodyNearby/);
      step();
      expect(answer).toBe(true);
    });
  it('put somewhere else between two steps, as the game puts a lost keeper back on his post: found in the next', () => {
    const sim = new Sim(level, { activation: true }), heard: boolean[] = [], keeper = body(5, 300, { canSleep: () => 'hold' });
    sim.add(body(1, 900, { faction: 'player' }));
    const mate = body(4, 200, { canSleep: (c?: SimContext) => (heard.push(bodyNearby(c!, mate)), 'hold') });
    for (const a of [mate, keeper]) sim.add(a);
    sim.step(emptyInput(), DT);
    keeper.pos.x = 201;
    sim.step(emptyInput(), DT);
    keeper.pos.x = 300;
    sim.step(emptyInput(), DT);
    expect(heard).toEqual([false, true, false]);
  });
  it('asked outside a step, everybody is asked', () => {
    const sim = new Sim(level, { activation: true }), a = body(2, 0), b = body(3, 100);
    for (const q of [a, b]) sim.add(q);
    sim.step(emptyInput(), DT);
    b.pos.x = 1;
    expect(bodyNearby(sim.context(emptyInput(), DT), a)).toBe(true);
  });
});
