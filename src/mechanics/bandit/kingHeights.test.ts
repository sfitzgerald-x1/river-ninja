// The Bandit King and a player on another floor than his (the bridge over the stream at his fort), or in a slot too narrow for him. He took "near" from the plan: below the
// bridge he stood under the player, on it over him, for as long as the player stayed; and he ran to and fro when he could not get in and found no place to throw from.
// Each row plays the same with the rules off (KING_TEST.heights): the old fault has to show there.
import { afterEach, describe, expect, it } from 'vitest';
import type { EnemySpawn, Level } from '../../core/contract';
import { distXZ, type Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { BANDIT_KING } from '../shared/tuning';
import { KING_AI, KING_TEST } from './king';
import { flatLevel, setupReal, solid } from './kingkit';

const T = 600_000;
type P3 = readonly [number, number, number];
let built: Level | null = null;
const journey = (): Level => (built ??= buildJourney(1));
const theKing = (l: Level): EnemySpawn => l.spawns.enemies.find((e) => e.boss === 'banditKing')!;
afterEach(() => {
  KING_TEST.heights = KING_TEST.stream = true;
});

interface Play {
  /** s of each attack's warning, and of each hit on the player */
  attacks: number[];
  hits: number[];
  /** s, the longest stretch without a warning, a blow under way or 2 m of walking */
  idle: number;
  walked: number;
  /** m between the two at the end */
  off: number;
  /** s until he first stood within 1 m of the place he ends at */
  there: number;
  trail: string;
}
/** He takes up the fight at his post, then both are put where the row wants them; the player is held there, whole. */
function play(level: Level, spawn: EnemySpawn, player: P3, king: P3 | null, secs: number): Play {
  const w = setupReal([structuredClone(spawn)], { ...spawn.pos, x: spawn.pos.x + 3 }, level, 0, { henchmen: false, check: false, autoRespawn: false });
  const k = w.king(), p = w.player, ph = w.sim.physics;
  const on = ([x, y, z]: P3): Vec3 => ({ x, y: ph.groundHeight(x, z, y + 0.4).y + 0.001, z });
  const at = on(player);
  for (let i = 0; i < 180 && !k.bossInfo().engaged; i++) w.step();
  expect(k.bossInfo().engaged, 'he has taken up the fight').toBe(true);
  Object.assign(k.pos, king ? on(king) : spawn.pos);
  Object.assign(k.vel, { x: 0, y: 0, z: 0 });
  const out: Play = { attacks: [], hits: [], idle: 0, walked: 0, off: 0, there: 0, trail: '' };
  const places: Vec3[] = [];
  let telling = false, still = 0, last = { ...k.pos }, from = { ...k.pos };
  for (let i = 0; i < secs * 60; i++) {
    Object.assign(p.pos, at);
    Object.assign(p.vel, { x: 0, y: 0, z: 0 });
    p.health.hp = p.health.max;
    if (i % 30 === 0) k.notice(w.ctx(), { ...at }, 'group');
    w.step();
    const t = i / 60, tell = k.view().telegraph !== undefined;
    if (tell && !telling) out.attacks.push(t);
    telling = tell;
    if (p.health.hp < p.health.max) out.hits.push(t);
    out.walked += distXZ(last, k.pos);
    last = { ...k.pos };
    places.push(last);
    if (tell || distXZ(from, k.pos) >= 2) {
      still = 0;
      from = { ...k.pos };
    } else still += 1 / 60;
    out.idle = Math.max(out.idle, still);
    if (i % 120 === 0) out.trail += ` ${t}:(${k.pos.x.toFixed(1)}, ${k.pos.y.toFixed(1)}, ${k.pos.z.toFixed(1)})`;
  }
  out.off = distXZ(k.pos, at);
  out.there = places.findIndex((q) => distXZ(q, last) <= 1) / 60;
  return out;
}
const told = (name: string, a: Play): string =>
  `[king heights] ${name}: ${a.attacks.length} attacks, first ${a.attacks[0]?.toFixed(1) ?? 'never'} s, ${a.hits.length} hits, idle at most ${a.idle.toFixed(1)} s, walked ${a.walked.toFixed(0)} m, ends ${a.off.toFixed(1)} m off, there after ${a.there.toFixed(1)} s`;

describe('the Bandit King and a player on another floor', () => {
  // where the player is, where he is, s within which he is up beside him and strikes: his way of 19 m at a walk, and 2 s for a cleaver he throws on the way
  it.each([
    ['on the east bridge, he in the stream beside it', [22.5, 6.02, -145], [22, 2.95, -143], 9],
    ['on the east bridge farther west, he in the stream', [20.5, 6.02, -145.5], [22, 2.95, -143], 9],
    ['on the bank over the stream, he in it', [22.5, 6.02, -143.5], [22, 2.95, -143], 9],
  ] as [string, P3, P3, number][])('%s: he comes up and strikes', (name, player, king, within) => {
    const a = play(journey(), theKing(journey()), player, king, 20);
    console.log(told(name, a));
    expect(a.attacks[0], 'the first attack').toBeLessThanOrEqual(4);
    expect(a.idle, 's idle').toBeLessThanOrEqual(4);
    expect(a.hits.length, 'hits').toBeGreaterThanOrEqual(3);
    expect(a.off, 'm off at the end').toBeLessThanOrEqual(3);
    expect(a.hits.filter((t) => t <= within).length, `hits within ${within} s`).toBeGreaterThanOrEqual(1);
    KING_TEST.heights = KING_TEST.stream = false;
    const b = play(journey(), theKing(journey()), player, king, 20);
    console.log(told(`${name}, the rule off`, b));
    expect(b.attacks.length, 'the rule off: he stands under him').toBe(0);
    expect(b.idle).toBeGreaterThan(15);
  }, T);

  it.each([
    ['from the bridge', [24.2, 6.05, -145.5] as P3, 4],
    ['from his post', null, 12],
  ] as [string, P3 | null, number][])('in the stream under the bridge, he %s: he finds a place to throw from', (name, king, first) => {
    const a = play(journey(), theKing(journey()), [24.5, 3.22, -145.5], king, 26);
    console.log(told(`in the stream, he ${name}`, a));
    expect(a.attacks.some((t) => t <= first), `an attack within ${first} s`).toBe(true);
    expect(a.idle, 's idle').toBeLessThanOrEqual(4);
    expect(a.hits.length, 'hits').toBeGreaterThanOrEqual(3);
    KING_TEST.heights = KING_TEST.stream = false;
    const b = play(journey(), theKing(journey()), [24.5, 3.22, -145.5], king, 26);
    console.log(told(`in the stream, he ${name}, the rule off`, b));
    expect(b.idle, 'the rule off: he stands over him').toBeGreaterThan(15);
  }, T);
});

describe('the Bandit King and a player who steps off a roof he had no way to', () => {
  // (that no way led to the roof must not outlast the step: he asks for a way to where the player is now)
  it.each([
    ['onto the east bridge, he in his court (what must not change: so it was without the rule too)', [22.5, 6.02, -145], null],
    ['into the stream', [24.5, 3.22, -145.5], null],
    ['onto the east bridge, he in the stream beside it', [22.5, 6.02, -145], [22, 2.95, -143]],
  ] as [string, P3, P3 | null][])('%s: within 4 s he is 2 m nearer or has begun an attack, and he hits', (name, to, king) => {
    const spawn = theKing(journey());
    const w = setupReal([structuredClone(spawn)], { ...spawn.pos, x: spawn.pos.x + 3 }, journey(), 0, { henchmen: false, check: false, autoRespawn: false });
    const k = w.king(), p = w.player, ph = w.sim.physics;
    const on = ([x, y, z]: P3): Vec3 => ({ x, y: ph.groundHeight(x, z, y + 0.4).y + 0.001, z });
    for (let i = 0; i < 180 && !k.bossInfo().engaged; i++) w.step();
    Object.assign(k.pos, spawn.pos);
    const held = (at: Vec3, i: number): void => {
      Object.assign(p.pos, at);
      Object.assign(p.vel, { x: 0, y: 0, z: 0 });
      p.health.hp = p.health.max;
      if (i % 30 === 0) k.notice(w.ctx(), { ...at }, 'group');
      w.step();
    };
    const roof = on([14.5, 15.01, -159.5]), at = on(to);
    for (let i = 0; i < 15 * 60; i++) held(roof, i);
    expect(k.cannotReach(), 'no way leads to the roof').toBe(true);
    if (king) Object.assign(k.pos, on(king));
    const d0 = distXZ(k.pos, at);
    let begun = Infinity, hits = 0, telling = k.view().telegraph !== undefined;
    for (let i = 0; i < 16 * 60; i++) {
      held(at, i);
      const tell = k.view().telegraph !== undefined;
      if ((tell && !telling) || distXZ(k.pos, at) <= d0 - 2) begun = Math.min(begun, i / 60);
      telling = tell;
      if (p.health.hp < p.health.max) hits++;
    }
    console.log(`[king heights] off the roof ${name}: under way or striking after ${begun.toFixed(2)} s, ${hits} hits in 16 s, ${d0.toFixed(1)} m off, then ${distXZ(k.pos, at).toFixed(1)}`);
    expect(begun, 's until he is under way or strikes').toBeLessThanOrEqual(4);
    expect(hits, 'hits').toBeGreaterThanOrEqual(1);
  }, T);
});

describe('the Bandit King and a player in the slot by the south tower, 1.0 m wide', () => {
  it.each([
    [10.5, 'his post', null], [12.5, 'his post', null],
    [10.5, 'the start of the stream', [17.9, 3.3, -116.3]], [12.5, 'the start of the stream', [17.9, 3.3, -116.3]],
  ] as [number, string, P3 | null][])('at x %f, he from %s: he goes where he has a line, throws, and hits', (x, name, king) => {
    const a = play(journey(), theKing(journey()), [x, 6, -155.5], king, 32);
    console.log(told(`slot ${x}, from ${name}`, a));
    // (59 m from his post round the court's west side, 65 m from the stream; he runs 9 m/s, and has to search first)
    expect(a.there, 's until he is there').toBeLessThanOrEqual(king ? 16 : 10);
    // (his pause between two throws is the attack's own; what he may not do is stand on when it is over)
    const throws = a.attacks.filter((t) => t >= a.there - 0.5), pause = BANDIT_KING.cleaverThrow.cooldown + BANDIT_KING.cleaverThrow.telegraph;
    expect(throws[0] - a.there, 's from there to his first warning').toBeLessThanOrEqual(0.5);
    for (const [i, t] of throws.entries()) expect((throws[i + 1] ?? 32) - t, `s from the warning at ${t.toFixed(1)} s to the next, or to the end`).toBeLessThanOrEqual(pause + 0.3);
    expect(a.hits.length, 'hits').toBeGreaterThanOrEqual(3);
    KING_TEST.heights = KING_TEST.stream = false; // (out of the stream he gets by another rule, kingStream.test.ts)
    const b = play(journey(), theKing(journey()), [x, 6, -155.5], king, 32);
    console.log(told(`slot ${x}, from ${name}, the rule off`, b));
    expect(b.attacks.length, 'the rule off: never').toBe(0);
  }, T);
});

describe('what stays as it was', () => {
  const spawn = (x: number, z: number): EnemySpawn => ({ id: 900, kind: 'shogun', boss: 'banditKing', pos: { x, y: 0, z }, yaw: 0, groupId: 9 }) as EnemySpawn;
  const same = (level: () => Level, player: P3, king: P3, secs: number): [Play, Play] => {
    const a = play(level(), spawn(0, 0), player, king, secs);
    KING_TEST.heights = false;
    return [a, play(level(), spawn(0, 0), player, king, secs)];
  };
  it('level ground: step for step', () => {
    const [a, b] = same(() => flatLevel(), [9, 0, 6], [0, 0, 0], 20);
    expect(a.attacks.length).toBeGreaterThan(3);
    expect(a).toEqual(b);
  }, T);
  it(`a player on a block of 1.1 m, under the ${KING_AI.perchDy} m up to which he strikes: he strikes from where he stands, step for step as before`, () => {
    const block = () => flatLevel([solid({ min: { x: 3, y: 0, z: -1 }, max: { x: 5, y: 1.1, z: 1 } }, 'stone')]);
    const [a, b] = same(block, [4, 1.1, 0], [0, 0, 0], 16);
    console.log(told('on a block of 1.1 m', a));
    expect(a.attacks[0]).toBeLessThanOrEqual(4);
    expect(a.walked, 'm walked').toBeLessThanOrEqual(12);
    expect(a).toEqual(b);
  }, T);
  // (his rule for another floor once had him ask for a way up there again and again, and lose the one he was on: 403 m in a minute instead of 204, and no attack either way)
  // (from the second of the two he now finds a place to throw from: 4 throws that hit where he had none, for 215 m instead of 205)
  it.each([[14.5, 15.01, -159.5], [13, 15.81, -161.7]] as P3[])('the tower at his fort, (%f, %f, %f), no way up: he runs no more than without the rules, and loses no throw he has without them', (...at) => {
    const a = play(journey(), theKing(journey()), at, null, 60);
    KING_TEST.heights = false;
    const b = play(journey(), theKing(journey()), at, null, 60);
    console.log(told('on the tower', a), told('on the tower, the rules off', b));
    expect(a.walked, 'm run in a minute').toBeLessThanOrEqual(b.walked * 1.1);
    // (nor may he lose the throws he has there without the stream's rule: on the second he stands in the stream south of the tower for them)
    KING_TEST.heights = true;
    KING_TEST.stream = false;
    const c = play(journey(), theKing(journey()), at, null, 60);
    console.log(told('on the tower, the stream\'s rule off', c));
    expect(a.attacks.length, 'attacks').toBeGreaterThanOrEqual(Math.max(b.attacks.length, c.attacks.length));
  }, T);
  it('a roof in the west of his fort, no way up: he finds a place from which he throws, farther off than his range', () => {
    const a = play(journey(), theKing(journey()), [-23.5, 12.01, -121.5], null, 40);
    KING_TEST.heights = false;
    const b = play(journey(), theKing(journey()), [-23.5, 12.01, -121.5], null, 40);
    console.log(told('on the western roof', a), told('on the western roof, the rules off', b));
    expect(a.attacks.length, 'attacks').toBeGreaterThanOrEqual(4);
    expect(b.attacks.length, 'the rules off: never').toBe(0);
  }, T);
  it('a roof with no way up, 5 m: the cleaver or the leap as before, no running to and fro', () => {
    const roof = () => flatLevel([solid({ min: { x: 6, y: 0, z: -4 }, max: { x: 14, y: 5, z: 4 } }, 'stone')]);
    const [a, b] = same(roof, [7, 5, 0], [0, 0, 0], 24);
    console.log(told('on a roof', a), told('on a roof, the rule off', b));
    expect(a.attacks.length, 'attacks').toBeGreaterThanOrEqual(b.attacks.length);
    expect(a.attacks.length).toBeGreaterThanOrEqual(3);
    expect(a.walked, 'm walked').toBeLessThanOrEqual(b.walked + 5);
  }, T);
});
