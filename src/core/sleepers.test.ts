// WHO NEED NOT BE ASKED (sleepers.ts). The same small world is played twice, once with a class that takes part (Actor.sleepsOn) and once with one that is asked on every
// step: at every kind of touch he has to wake on the very same step. A change nobody reports is the control: there the one who is not asked must be late.
import { describe, expect, it } from 'vitest';
import type { Actor, EnemySpawn, GameEvents, Level, SimContext } from './contract';
import { emptyInput } from './input';
import { Sim } from './sim';
import { UNASKED } from './sleepers';
import { makeTestLevel } from './testLevel';

/** AT: the step of the touch. Neither on it nor on the next is it his turn to be asked (id 5), or he would wake in time without any report. */
const DT = 1 / 60, FAR = 500, AT = 43;
interface Fake extends Actor { asked: number; rested: number; ran: number[]; stirred: boolean; own: boolean; groupId: number; }
let step = 0;
function fake(id: number, groupId: number, x: number, takesPart: boolean, sleeps: (ctx: SimContext, a: Fake) => boolean = (_c, a) => !a.stirred): Fake {
  const a = {
    id, groupId, faction: 'enemy', kind: 'ninja', pos: { x, y: 0, z: 0 }, asked: 0, rested: 0, ran: [] as number[], stirred: false, own: true,
    alive: () => true, update: () => void a.ran.push(step), canSleep: (c: SimContext) => (a.asked++, sleeps(c, a)),
    ...(takesPart ? { sleepsOn: () => (a.rested++, a.own) } : {}),
  } as unknown as Fake;
  return a;
}
type World = { sim: Sim; he: Actor & { up: boolean }; him: Fake };
/** The groups 900 to 919 have their posts far off. */
function level(): Level {
  const l = makeTestLevel(), [e] = l.spawns.enemies;
  l.spawns.enemies = [...l.spawns.enemies, ...Array.from({ length: 20 }, (_, i) => ({ ...e, id: 9000 + i, groupId: 900 + i, pos: { x: FAR, y: 0, z: 0 }, patrol: undefined, ambush: undefined }))];
  return l;
}
function world(takesPart: boolean, group = 900): World {
  const sim = new Sim(level(), { activation: true });
  const he = { ...fake(1, 0, 0, false), faction: 'player', up: true, update: () => {}, alive: () => he.up } as unknown as World['he'];
  const him = fake(5, group, FAR, takesPart);
  sim.add(he);
  sim.add(him);
  return { sim, he, him };
}
/** The steps on which he is updated. */
function play(takesPart: boolean, touch: (w: World) => void, before?: (w: World) => void): { ran: number[]; w: World } {
  const w = world(takesPart);
  before?.(w);
  for (step = 0; step < 80; step++) {
    if (step === AT) touch(w);
    w.sim.step(undefined, DT);
  }
  return { ran: w.him.ran, w };
}
const event = (type: keyof GameEvents) => (w: World) => { w.him.stirred = true; w.sim.events.emit(type, {} as never); };
let mate: Fake;

const TOUCHES: Record<string, { touch: (w: World) => void; before?: (w: World) => void; late?: number }> = {
  'a hit': { touch: event('hit') },
  'an alarm of the gate': { touch: event('gateAlarm') },
  'a star that strikes somewhere': { touch: event('projectileImpact') },
  'his respawn': { touch: event('playerRespawn') },
  'a battle set back': { touch: event('battleReset') },
  'he leaps across the map': { touch: (w) => { w.him.stirred = true; w.he.pos.z += 7; } },
  'he dies': { touch: (w) => { w.him.stirred = true; w.he.up = false; } },
  'a gate moves': { touch: (w) => { w.him.stirred = true; w.sim.physics.setDynamicSolids([]); } },
  'somebody joins the world': { touch: (w) => { w.him.stirred = true; w.sim.add(fake(77, 901, FAR + 50, false)); } },
  'one joins and another leaves in the same step': {
    before: (w) => { mate = fake(4, 901, FAR + 50, true, () => true); w.sim.add(mate); },
    touch: (w) => { w.him.stirred = true; (mate as Actor).gone = () => true; w.sim.context(emptyInput(), DT).spawnActor!(fake(78, 902, FAR + 50, true, () => true)); },
    late: 1, // (both at the end of the step: he hears of it in the next, asked or not)
  },
  'something of his own (sleepsOn says no)': { touch: (w) => { w.him.stirred = true; w.him.own = false; } },
  'a mate of a class that takes no part wakes': {
    before: (w) => { mate = fake(4, 900, FAR + 40, false); w.sim.actors.splice(1, 0, mate); w.him.canSleep = () => (w.him.asked++, !mate.stirred); },
    touch: () => { mate.stirred = true; },
  },
  'one of another group beside him wakes': {
    before: (w) => { mate = fake(4, 901, FAR + 2, false); w.sim.actors.splice(1, 0, mate); w.him.canSleep = () => (w.him.asked++, !mate.stirred); },
    touch: () => { mate.stirred = true; },
  },
};

describe('a far sleeper is not asked on every step', () => {
  for (const [name, { touch, before, late }] of Object.entries(TOUCHES))
    it(`${name}: he wakes on the step he would have`, () => {
      const told = late ? (w: World) => { touch(w); w.him.stirred = false; const can = w.him.canSleep!; w.him.canSleep = (c) => (step > AT && (w.him.stirred = true), can.call(w.him, c)); } : touch;
      const today = play(false, told, before), now = play(true, told, before);
      expect(today.ran[0]).toBe(AT + (late ?? 0));
      expect(now.ran).toEqual(today.ran);
      expect(now.w.him.rested, 'steps he was not asked on').toBeGreaterThan(20);
    });

  it('the control: what nobody reports he hears of late, and by less than a round', () => {
    const now = play(true, (w) => { w.him.stirred = true; });
    expect(now.ran[0]).toBeGreaterThan(AT);
    expect(now.ran[0]).toBeLessThan(AT + UNASKED.every);
  });

  it('asleep he is asked once a round, each on a step of his own', () => {
    const w = world(true), others = Array.from({ length: 15 }, (_, i) => fake(6 + i, 902 + i, FAR + 20 * i, true));
    for (const o of others) w.sim.add(o);
    for (let i = 0; i < 8; i++) w.sim.step(undefined, DT);
    const all = [w.him, ...others], sum = () => all.reduce((n, a) => n + a.asked, 0);
    const most = Array.from({ length: 40 }, () => { const n = sum(); w.sim.step(undefined, DT); return sum() - n; });
    expect(most).toEqual(Array(40).fill(all.length / UNASKED.every));
    expect(all.some((a) => a.ran.length)).toBe(false);
  });

  it('on every step he is asked or he rests, never both and never neither', () => {
    const { w } = play(true, () => {});
    expect(w.him.asked + w.him.rested).toBe(80);
  });

  it('near the player, or with something of his group near him, he is asked on every step', () => {
    const near = world(true);
    (near.him.pos as { x: number }).x = 125;
    const post = makeTestLevel().spawns.enemies[0], w = world(true, post.groupId);
    Object.assign(w.he.pos, { x: post.pos.x, z: post.pos.z });
    (w.him.pos as { x: number }).x = post.pos.x + FAR;
    for (const q of [near, w]) {
      for (let i = 0; i < 40; i++) q.sim.step(undefined, DT);
      expect([q.him.asked, q.him.rested]).toEqual([40, 0]);
    }
  });

  it('a group nobody has entered is asked on every step; entered later it counts from then on, its ground too', () => {
    const w = world(true, 950), run = () => { const { asked } = w.him; for (let i = 0; i < 40; i++) w.sim.step(undefined, DT); return w.him.asked - asked; };
    expect(run(), 'nothing known of it').toBe(40);
    const spawn: EnemySpawn = { ...w.sim.level.spawns.enemies.at(-1)!, id: 9950, groupId: 950 };
    w.sim.level.spawns.enemies.push(spawn);
    expect(run(), 'its post is far off').toBeLessThan(8);
    (w.sim.level as { battles?: unknown[] }).battles = [...(w.sim.level.battles ?? []), { groupId: 950, ground: [{ min: { x: -5, y: 0, z: -5 }, max: { x: 5, y: 9, z: 5 } }] }];
    expect(run(), 'the player stands on its ground').toBe(40);
  });
});
