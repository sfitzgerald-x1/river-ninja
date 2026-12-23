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
import { CrossingHints, footing, pursued } from './crossingHints';
import { parseSave, serializeSave, type RunSave } from './runSave';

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
  const p = { pos: { x: 0, y: 0, z: -5 }, alive: true, grounded: true, swimming: false, alert: false, power: true };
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

  it('stepping off counts like a jump; a landing, a swim or a death ends the flight, and a return with no flight is none', () => {
    const back = (r: ReturnType<typeof rig>) => {
      r.bus.emit('playerReturned', { pos: { x: 0, y: 0, z: -2 }, reason: 'water' });
      r.put(-2);
    };
    /** Two attempts, each ended by `end` before the water returns him: what shows then. */
    const after = (end: (r: ReturnType<typeof rig>) => void) => {
      const r = rig();
      for (let i = 0; i < 2; i++) {
        r.put(-0.1);
        r.put(0.1, false, -0.05); // off the edge, no jump
        r.put(1, false, -1);
        end(r);
        back(r);
      }
      return r.take().pop();
    };
    expect(after(() => undefined)).toBe('7:2');
    expect(after((r) => { r.put(8, true, -6); r.put(9, false, -6); })).toBe('7:1'); // he lands on a rock, then goes in from there
    expect(after((r) => { r.p.swimming = true; r.put(8, false, -6); r.p.swimming = false; r.put(9, false, -6); })).toBe('7:1');
    expect(after((r) => { r.p.alive = false; r.step(); r.p.alive = true; r.put(8, false, -6); })).toBe('7:1');
    const stood = rig();
    stood.put(-1);
    back(stood);
    back(stood);
    expect(stood.take()).toEqual(['7:1']);
  });

  it('walking off the bank just beside the near ground, twice, counts nothing', () => {
    const r = rig();
    for (let i = 0; i < 2; i++) {
      r.p.pos = { x: 3.8, y: 0, z: -0.1 }; // 0.8 m beside `near`, never in it
      r.p.grounded = true;
      r.step();
      r.p.pos = { x: 3.8, y: -1, z: 1 };
      r.p.grounded = false;
      r.step();
      r.bus.emit('playerReturned', { pos: { x: 3.8, y: 0, z: -1 }, reason: 'water' });
      r.step();
    }
    r.put(-5);
    expect(r.take()).toEqual(['7:1']); // the line, no ghost
    r.fall();
    expect(r.take()).toEqual(['7:0', '7:0 first', '7:1']); // his first fall here
  });

  it('crossed ids of another map do nothing here and survive every save; when their crossing is back, it is still crossed', () => {
    const base = { v: 1, level: 'ascent', seed: 3, shrine: null, shrines: [], pose: null, time: 10, kills: 0, deaths: 0, bosses: 0, beaten: [], rung: [], abilities: [], killed: [], counted: [], spent: [], savedAt: 0 } as unknown as RunSave;
    const reload = (s: RunSave) => parseSave(serializeSave(s), { level: 'ascent', seed: 3 })!;
    const at = (id: number): Crossing => ({ ...GORGE, id });
    let save = reload({ ...base, crossed: [99, 7] });
    for (const map of [[GORGE], [], [GORGE]]) {
      const hints = new CrossingHints(map, new EventBus<GameEvents>(), save.crossed);
      expect(hints.crossedIds()).toEqual([7, 99]);
      save = reload({ ...save, crossed: hints.crossedIds() });
    }
    const bus = new EventBus<GameEvents>();
    const said: number[] = [];
    bus.on('hint', (e) => said.push(e.id));
    new CrossingHints([at(99), at(5)], bus, save.crossed).step({ pos: { x: 0, y: 0, z: -5 }, alive: true, grounded: true, swimming: false, pursued: () => false, has: () => true });
    expect(said).toEqual([5]);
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

describe('a bridge of two jumps with a pillar between its halves (Crossing.chain, lineAfter)', () => {
  // the near half z ≤ 0, the pillar z 14 … 19, the far half z ≥ 33; 1 and 2 going out, 3 and 4 coming back
  const HALF = box3(-3, -0.5, -10, 3, 3, 0), PILLAR = box3(-3, -0.5, 14, 3, 3, 19), FAR = box3(-3, -0.5, 33, 3, 3, 43);
  const jump = (id: number, near: Crossing['near'], landing: Crossing['landing'], z0: number, z1: number, more: Partial<Crossing>): Crossing => ({
    id, power: 'phase', near, landing, lipY: 0, rise: [{ x: 0, y: 0, z: z0 }, { x: 0, y: 3, z: (z0 + z1) / 2 }], step: { from: { x: 0, y: 3, z: (z0 + z1) / 2 }, to: { x: 0, y: 3, z: z1 } }, ...more,
  });
  const OUT = { chain: 1, lineAfter: 3 }, BACK = { chain: 2, lineAfter: 3 };
  const bridge = [jump(1, HALF, PILLAR, -0.3, 15, OUT), jump(2, PILLAR, FAR, 18.7, 34, OUT), jump(3, FAR, PILLAR, 33.3, 18, BACK), jump(4, PILLAR, HALF, 14.3, -1, BACK)];
  function two(defs: Crossing[] = bridge) {
    const bus = new EventBus<GameEvents>();
    const said: string[] = [];
    bus.on('hint', (e) => said.push(`${e.id}:${e.stage}${e.lacksPower ? ' lacks' : ''}${e.firstFall ? ' first' : ''}`));
    const hints = new CrossingHints(defs, bus);
    const p = { pos: { x: 0, y: 0, z: -5 }, alive: true, grounded: true, swimming: false, power: true };
    const put = (z: number, grounded = true, y = 0) => {
      p.pos = { x: 0, y, z };
      p.grounded = grounded;
      hints.step({ ...p, pursued: () => false, has: () => p.power });
    };
    /** From the ground at `from` into the water before `z`, and set down again at `home`. */
    const fall = (from: number, z: number, home: number) => {
      put(from);
      put(z, false, 2);
      bus.emit('playerReturned', { pos: { x: 0, y: 0, z: home }, reason: 'water' });
      put(home, false);
      put(home);
    };
    const go = (from: number, to: number) => (put(from), put((from + to) / 2, false, 3), put(to));
    /** Falls at the first or the second jump, starting from the near half (out) or from the far one. */
    const out = { first: () => fall(-1, 7, -2), second: () => (go(-1, 16), fall(18, 25, -2)) };
    const home = { first: () => fall(34, 25, 35), second: () => (go(34, 17), fall(15, 7, 35)) };
    /** What shows after it, standing on that half: the last word on the crossing `id`, 0 when nothing was said. */
    const shows = (id: number) => Number(said.filter((q) => q.startsWith(`${id}:`)).pop()?.[2] ?? 0);
    return { bus, hints, p, put, fall, go, out, home, shows, take: () => said.splice(0) };
  }

  it('nothing before the third fall; three at the second jump alone bring the line, on the half he starts from, and never a ghost', () => {
    const r = two();
    r.put(-5);
    expect(r.take()).toEqual([]);
    r.out.second();
    r.out.second();
    expect(r.take()).toEqual(['1:0 first']);
    r.out.second();
    expect(r.take()).toEqual(['1:1']);
    r.go(-1, 16); // (on the pillar: no line there)
    expect(r.take()).toEqual(['1:0']);
    r.fall(18, 25, -2);
    r.out.first();
    r.out.first();
    expect(r.take().filter((q) => q.includes(':2'))).toEqual([]);
  });

  it('one fall at the first jump and two at the second are three', () => {
    const r = two();
    r.out.first();
    r.out.second();
    expect(r.shows(1)).toBe(0);
    r.out.second();
    expect(r.shows(1)).toBe(1);
  });

  it('reaching the pillar resets nothing, its edge included; reaching the far half does', () => {
    const r = two();
    r.out.first();
    r.out.first();
    r.go(-1, 13.7); // he comes down with his middle still short of the pillar
    r.put(16);
    r.fall(18, 25, -2);
    expect(r.shows(1)).toBe(1);
    r.go(-1, 16);
    r.go(18, 35);
    r.take();
    r.go(34, 17); // back again, without a fall
    r.go(15, -5);
    expect([r.shows(1), r.shows(3)]).toEqual([0, 0]);
    r.out.second();
    r.out.first();
    expect(r.shows(1)).toBe(0);
    r.out.second();
    expect(r.shows(1)).toBe(1);
  });

  it('each direction on its own: a fall from the pillar counts for the way he came', () => {
    const r = two();
    r.out.second();
    r.out.second();
    r.go(-1, 16);
    r.go(18, 35);
    expect(r.take()).toEqual(['1:0 first']);
    r.home.second(); // the first of the way back, not the third
    r.home.first();
    expect(r.take()).toEqual([]);
    r.home.second();
    expect(r.take()).toEqual(['3:1']);
    r.go(34, 17);
    r.go(15, -5);
    expect(r.take()).toEqual(['3:0']); // and none of them counts for the way out
    r.out.first();
    r.out.first();
    expect(r.shows(1)).toBe(0);
    r.out.first();
    expect(r.shows(1)).toBe(1);
  });

  it('set down on the pillar without having come over a jump, he is on neither way: a fall from it counts for none', () => {
    const r = two();
    for (let i = 0; i < 4; i++) r.fall(16, 25, 16);
    r.put(-5);
    r.put(35);
    expect(r.take()).toEqual([]);
  });

  it('a death keeps the count and ends the way; without the power the line says so', () => {
    const r = two();
    r.out.second();
    r.out.second();
    r.go(-1, 16);
    r.p.alive = false;
    r.put(16);
    r.p.alive = true;
    r.p.power = false;
    r.take();
    r.out.first();
    expect(r.take()).toEqual(['1:1 lacks']);
  });

  it('a crossing without the two fields hears nothing of a bridge beside it: word for word what it says alone', () => {
    const play = (defs: Crossing[]) => {
      const r = two(defs);
      const alone = { near: -5, over: 7 };
      const walk = () => {
        r.put(alone.near);
        for (let i = 0; i < 2; i++) r.fall(-1, alone.over, -2);
        r.go(-1, 16);
        r.fall(-1, alone.over, -2);
        r.fall(-1, alone.over, -2);
      };
      walk();
      r.put(200);
      return r.take().filter((q) => q.startsWith('9:'));
    };
    const own = jump(9, HALF, PILLAR, -0.3, 15, {});
    const alone = play([own]);
    expect(alone).toEqual(['9:1', '9:0', '9:0 first', '9:1', '9:0', '9:2', '9:0', '9:2', '9:0']);
    // (`firstFall` is one notice a run, on the first crossing in the list that saw the fall)
    expect(play([own, ...bridge])).toEqual(alone);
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
      return hints.step({ pos: player.pos, alive: player.alive(), ...footing(player.motor), pursued: () => pursued(sim.actors), has: () => true });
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

  it('a sprint off the edge that runs across the river, sinks and is returned is a fall', () => {
    // a deck that ends at z 0 (he stands on its edge with his middle past it, outside `near`), then a 60 m river 2 m down
    // whose boundary water lies well under its surface
    const level = {
      terrain: terrainFromFn(-40, -60, 1, 81, 141, () => -8), solids: [{ id: 9, box: box3(-40, -8, -60, 40, 0, 0), material: 'stone' }], decor: [], forts: [], pickups: [],
      rivers: [{ points: [{ x: -40, y: 30.5 }, { x: 40, y: 30.5 }], widths: [59, 59], surfaceY: [-2, -2], flow: 0 }],
      zones: [{ id: 1, kind: 'deepWater', box: box3(-40, -9, 1, 40, -3.5, 60) }],
      bounds: box3(-40, -20, -60, 40, 60, 80), spawns: { player: { x: 0, y: 0, z: -30 }, playerYaw: 0, enemies: [] }, checkpoints: [{ id: 1, pos: { x: 0, y: 0, z: -30 } }],
    } as unknown as Level;
    const sim = new Sim(level);
    const player = createPlayer({ spawn: level.spawns.player, yaw: 0, combat: createCombatKit().combat, autoRespawn: false });
    sim.add(player);
    player.bindEvents(sim.events);
    let returns = 0;
    let firsts = 0;
    sim.events.on('playerReturned', (e) => { if (e.reason === 'water') returns++; });
    sim.events.on('hint', (e) => { if (e.firstFall) firsts++; });
    const hints = new CrossingHints([GORGE], sim.events);
    let skimmed = 0;
    let past = 0;
    for (let i = 0; i < 1200 && !returns; i++) {
      sim.step(scriptedInput(['forward', 'sprint']), FIXED_DT);
      if (player.motor.skimming && player.motor.grounded) skimmed++; // ("grounded" to the motor)
      if (player.motor.grounded && !player.motor.skimming && player.pos.z > 0) past++;
      hints.step({ pos: player.pos, alive: player.alive(), ...footing(player.motor), pursued: () => false, has: () => true });
    }
    expect([past > 0, skimmed > 0, returns, firsts]).toEqual([true, true, 1, 1]);
  }, 30_000);
});

describe('who counts as after him', () => {
  const foe = (o: object) => ({ faction: 'enemy', kind: 'ninja', alive: () => true, hp: () => 1, awareness: () => 'alert', notice: () => undefined, ...o }) as unknown as Actor;
  it('a boss in his fight or a hostile on alert; not a boss at his post, the dead, or the merely suspicious', () => {
    const boss = (engaged: boolean) => foe({ kind: 'shogun', bossInfo: () => ({ engaged }) });
    expect([pursued([boss(true)]), pursued([foe({})])]).toEqual([true, true]);
    expect(pursued([boss(false), foe({ alive: () => false, hp: () => 0 }), foe({ awareness: () => 'suspicious' }), foe({ faction: 'player' })])).toBe(false);
    // the Shogun's echo while it appears (alive, no hit points yet), and an assassin between two places (the reverse)
    expect([pursued([foe({ hp: () => 0 })]), pursued([foe({ alive: () => false })])]).toEqual([true, true]);
  });
});
