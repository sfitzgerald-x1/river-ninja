import { describe, expect, it } from 'vitest';
import type { Actor, Crossing, GameEvents, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { EventBus } from '../core/events';
import { scriptedInput } from '../core/input';
import { box3 } from '../core/math';
import { Sim } from '../core/sim';
import { terrainFromFn } from '../core/terrain';
import { createCombatKit } from '../mechanics/combat';
import { createPlayer } from '../mechanics/player';
import { CrossingHints, pursued } from './crossingHints';

const GORGE: Crossing = {
  id: 7, power: 'phase', near: box3(-3, -0.5, -10, 3, 3, 0), landing: box3(-3, -0.5, 14, 3, 3, 20), lipY: 0,
  rise: [{ x: 0, y: 0, z: -0.3 }, { x: 0, y: 3, z: 7 }], step: { from: { x: 0, y: 3, z: 7 }, to: { x: 0, y: 3, z: 13 } },
  beyond: [box3(-50, -5, 20, 50, 40, 200)], curtain: box3(-10, -9, 10.7, 10, 12, 11),
};
function rig(saved: number[] = []) {
  const bus = new EventBus<GameEvents>();
  const said: string[] = [];
  bus.on('hint', (e) => said.push(`${e.id}:${e.stage}${e.lacksPower ? ' lacks' : ''}${e.firstFall ? ' first' : ''}`));
  const hints = new CrossingHints([GORGE], bus, saved);
  const p = { pos: { x: 0, y: 0, z: -5 }, alive: true, grounded: true, alert: false, power: true };
  const step = () => hints.step({ ...p, pursued: () => p.alert, has: () => p.power });
  const put = (z: number, grounded = true, y = 0) => { p.pos = { x: 0, y, z }; p.grounded = grounded; step(); };
  /** A jump from the near side that the water ends. */
  const fall = (reason: 'water' | 'hazard' | 'unstuck' = 'water') => {
    put(-1);
    put(5, false, 2);
    bus.emit('playerReturned', { pos: { x: 0, y: 0, z: -2 }, reason });
    put(-2, false); // being set down
    put(-2);
  };
  const take = () => said.splice(0);
  return { bus, hints, p, step, put, fall, take };
}

describe('the hint at a crossing', () => {
  it('the line while he stands on the near ground; gone when he leaves it, when a hostile is alert, and when he dies', () => {
    const r = rig();
    r.put(-30);
    expect(r.take()).toEqual([]);
    r.put(-5);
    r.put(-4);
    expect(r.take()).toEqual(['7:1']);
    r.put(2, false, 2);
    expect(r.take()).toEqual(['7:0']);
    r.put(-4);
    r.p.alert = true;
    r.step();
    r.p.alert = false;
    r.step();
    r.p.alive = false;
    r.step();
    expect(r.take()).toEqual(['7:1', '7:0', '7:1', '7:0']);
  });

  it('two falls bring the ghost, once he stands again; the first says so once; "unstuck" and a swim elsewhere are no falls', () => {
    const r = rig();
    r.put(-5);
    r.fall('unstuck');
    r.put(-30);
    r.bus.emit('playerReturned', { pos: { x: 0, y: 0, z: -30 }, reason: 'water' });
    r.put(-5);
    r.take();
    r.fall();
    expect(r.take()).toEqual(['7:0', '7:0 first', '7:1']);
    r.fall();
    expect(r.take()).toEqual(['7:0', '7:2']);
  });

  it('crossed: no line again and the count starts over; two more falls bring line and ghost back', () => {
    const r = rig();
    r.fall();
    r.put(5, false, 3);
    r.put(15);
    expect(r.hints.crossedIds()).toEqual([7]);
    r.take();
    r.fall();
    expect(r.take()).toEqual([]);
    r.fall();
    expect(r.take()).toEqual(['7:2']);
  });

  it('landing on the far rim beside the bridge counts as crossed: neither the line nor the ghost comes back', () => {
    const r = rig();
    r.fall();
    r.fall();
    expect(r.take().pop()).toBe('7:2');
    r.put(5, false, 3);
    r.p.pos = { x: 12, y: 0, z: 21 }; // outside `landing`, inside `beyond`
    r.step();
    expect([r.hints.crossedIds(), r.take()]).toEqual([[], ['7:0']]); // (still in the air above it)
    r.p.grounded = true;
    r.step();
    expect(r.hints.crossedIds()).toEqual([7]);
    r.put(-5);
    r.put(-4);
    expect(r.take()).toEqual([]);
    // crossed before: two new falls bring the ghost, and landing there again sets the count back to zero
    r.fall();
    r.fall();
    expect(r.take()).toEqual(['7:2']);
    r.p.pos = { x: 12, y: 0, z: 21 };
    r.step();
    r.fall();
    expect(r.take()).toEqual(['7:0']); // one fall is not two
    r.fall();
    expect(r.take()).toEqual(['7:2']);
  });

  it('without the power the line says so, and there is no ghost', () => {
    const r = rig();
    r.p.power = false;
    r.put(-5);
    expect(r.take()).toEqual(['7:1 lacks']);
    r.fall();
    r.fall();
    expect(r.take().filter((s) => s.startsWith('7:2'))).toEqual([]);
    r.p.power = true;
    r.step();
    expect(r.take()).toEqual(['7:2']);
  });

  it('saved as crossed, or started past it: no line; a death keeps the count', () => {
    const saved = rig([7]);
    saved.put(-5);
    expect(saved.take()).toEqual([]);
    const past = rig();
    past.p.pos = { x: 10, y: 0, z: 90 }; // a start, or a resume, on the far side
    past.step();
    past.put(-5);
    expect([past.take(), past.hints.crossedIds()]).toEqual([[], [7]]);
    const r = rig();
    r.fall();
    r.p.alive = false;
    r.step();
    r.p.alive = true;
    r.fall();
    expect(r.take().pop()).toBe('7:2');
  });
});

describe('with the real player and real water', () => {
  it('two runs off the edge: the water returns him, the line comes back, then the ghost; the power’s owner lands and is done', () => {
    // near ground z ≤ 0, a 14 m gap of boundary water, the far ground from z 14
    const level = {
      terrain: terrainFromFn(-40, -40, 1, 81, 121, (_x, z) => (z > 0 && z < 14 ? -8 : 0)), solids: [], rivers: [], decor: [], forts: [], pickups: [],
      zones: [{ id: 1, kind: 'deepWater', box: box3(-40, -9, 0.5, 40, -1.5, 13.5) }],
      bounds: box3(-40, -20, -40, 40, 60, 80), spawns: { player: { x: 0, y: 0, z: -6 }, playerYaw: 0, enemies: [] }, checkpoints: [{ id: 1, pos: { x: 0, y: 0, z: -6 } }],
    } as unknown as Level;
    const sim = new Sim(level);
    const kit = createCombatKit();
    const player = createPlayer({ spawn: level.spawns.player, yaw: 0, combat: kit.combat, autoRespawn: false });
    sim.add(player);
    player.bindEvents(sim.events);
    const said: string[] = [];
    let returns = 0;
    sim.events.on('hint', (e) => said.push(`${e.stage}${e.firstFall ? ' first' : ''}`));
    sim.events.on('playerReturned', () => returns++);
    const hints = new CrossingHints([GORGE], sim.events);
    const step = (down: string[] = []) => {
      sim.step(scriptedInput(down as never[]), FIXED_DT);
      return hints.step({ pos: player.pos, alive: player.alive(), grounded: player.view().grounded, pursued: () => pursued(sim.actors), has: () => true });
    };
    const settle = (n = 90) => { for (let i = 0; i < n; i++) step(); };
    settle();
    expect(said.splice(0)).toEqual(['1']);
    for (const [after, now] of [[1, '1'], [2, '2']] as const) {
      const hp = player.hp();
      for (let i = 0; i < 600 && returns < after; i++) step(['forward']);
      expect(returns).toBe(after);
      settle();
      const heard = said.splice(0);
      expect(heard[0]).toBe('0');
      // the water puts him down standing, so the notice of the first fall comes with the line itself
      expect(heard.filter((s) => s.endsWith(' first'))).toEqual(after === 1 ? ['1 first'] : []);
      expect(heard[heard.length - 1][0]).toBe(now);
      expect(player.hp()).toBe(hp);
    }
    // over: put down on the far side, as a step through would
    player.teleport({ x: 0, y: 0.02, z: 17 }, sim.context(scriptedInput([]), FIXED_DT), 0);
    let news = 0;
    for (let i = 0; i < 60; i++) if (step()) news++;
    expect([news, hints.crossedIds(), said.pop()]).toEqual([1, [7], '0']);
  }, 30_000);
});

describe('who counts as after him', () => {
  const foe = (o: object) => ({ faction: 'enemy', kind: 'ninja', hp: () => 1, awareness: () => 'alert', notice: () => undefined, ...o }) as unknown as Actor;
  it('a boss in his fight or a hostile on alert; not a boss at his post, the dead, or the merely suspicious', () => {
    const boss = (engaged: boolean) => foe({ kind: 'shogun', bossInfo: () => ({ engaged }) });
    expect([pursued([boss(true)]), pursued([foe({})])]).toEqual([true, true]);
    expect(pursued([boss(false), foe({ hp: () => 0 }), foe({ awareness: () => 'suspicious' }), foe({ faction: 'player' })])).toBe(false);
  });
});
