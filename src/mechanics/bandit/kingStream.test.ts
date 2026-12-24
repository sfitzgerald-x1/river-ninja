// The Bandit King down in the stream at his fort, and a player he has no way to, far off on a wall or a roof. He took it for granted that he could reach him, walked straight
// at him, and stood against the bank for as long as the player stayed. Each row plays the same with the rule off (KING_TEST.stream): the old fault has to show there.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Level } from '../../core/contract';
import { distXZ, type Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { GroundPlanner } from './groundPath';
import { KING_TEST } from './king';
import { setupReal } from './kingkit';

const T = 600_000;
type P3 = readonly [number, number, number];
let built: Level | null = null;
const journey = (): Level => (built ??= buildJourney(1));
const BED: P3 = [17.93, 3.3, -116.3];
afterEach(() => {
  KING_TEST.stream = true;
});

interface Play {
  /** s until he has walked 2 m, and until he stands on his court's floor or higher (never: Infinity) */
  under: number;
  out: number;
  /** s of each attack's warning, and of each hit */
  attacks: number[];
  hits: number[];
  /** s, the longest stretch in which he wants to go at 2 m/s or more and does not get on */
  pressed: number;
  /** the most in one step: questions to his planner, and to the ground */
  asked: number;
  ground: number;
  /** s he was down there again after that */
  again: number;
  walked: number;
  ends: Vec3;
}
/** `to`: the player runs to and fro between the two places, 9 m/s; else he stays at the first. */
function play(player: P3, secs: number, to: P3 = player, king: P3 | null = BED): Play {
  const level = journey(), spawn = level.spawns.enemies.find((e) => e.boss === 'banditKing')!;
  const w = setupReal([structuredClone(spawn)], { ...spawn.pos, x: spawn.pos.x + 3 }, level, 0, { henchmen: false, check: false, autoRespawn: false });
  const k = w.king(), p = w.player, ph = w.sim.physics;
  const on = ([x, y, z]: P3): Vec3 => ({ x, y: ph.groundHeight(x, z, y + 0.4).y + 0.001, z });
  for (let i = 0; i < 180 && !k.bossInfo().engaged; i++) w.step();
  expect(k.bossInfo().engaged, 'he has taken up the fight').toBe(true);
  Object.assign(k.pos, king ? on(king) : spawn.pos);
  Object.assign(k.vel, { x: 0, y: 0, z: 0 });
  const there = Math.hypot(to[0] - player[0], to[2] - player[2]);
  const place = (t: number): Vec3 => {
    const s = there ? (t * 9) % (2 * there) : 0, f = there ? (s <= there ? s : 2 * there - s) / there : 0;
    return on([player[0] + (to[0] - player[0]) * f, player[1] + (to[1] - player[1]) * f + 0.5, player[2] + (to[2] - player[2]) * f]);
  };
  const out: Play = { under: Infinity, out: Infinity, attacks: [], hits: [], pressed: 0, asked: 0, ground: 0, again: 0, walked: 0, ends: { ...k.pos } };
  let telling = false, pressing = 0, down = true;
  const wish = (k as unknown as { wish: { x: number; z: number } });
  const questions = vi.spyOn(GroundPlanner.prototype, 'path'), looks = vi.spyOn(ph, 'groundHeight');
  for (let i = 0; i < secs * 60; i++) {
    const at = place(i / 60);
    Object.assign(p.pos, at);
    Object.assign(p.vel, { x: 0, y: 0, z: 0 });
    p.health.hp = p.health.max;
    if (i % 30 === 0) k.notice(w.ctx(), { ...at }, 'group');
    questions.mockClear();
    looks.mockClear();
    w.step();
    out.asked = Math.max(out.asked, questions.mock.calls.length);
    out.ground = Math.max(out.ground, looks.mock.calls.length);
    const t = i / 60, tell = k.view().telegraph !== undefined;
    if (tell && !telling) out.attacks.push(t);
    telling = tell;
    if (p.health.hp < p.health.max) out.hits.push(t);
    pressing = Math.hypot(wish.wish.x, wish.wish.z) >= 2 && distXZ(out.ends, k.pos) * 60 < 0.5 ? pressing + 1 / 60 : 0;
    out.pressed = Math.max(out.pressed, pressing);
    out.walked += distXZ(out.ends, k.pos);
    out.ends = { ...k.pos };
    if (out.walked >= 2) out.under = Math.min(out.under, t);
    if (k.pos.y > spawn.pos.y - 0.3) {
      out.out = Math.min(out.out, t);
      down = false;
    } else if (!down && k.pos.y < spawn.pos.y - 2) out.again += 1 / 60;
  }
  questions.mockRestore();
  looks.mockRestore();
  return out;
}
const told = (name: string, a: Play): string =>
  `[king stream] ${name}: under way after ${a.under.toFixed(1)} s, out of the stream after ${a.out.toFixed(1)} s, down again for ${a.again.toFixed(1)} s, ${a.attacks.length} attacks (first ${a.attacks[0]?.toFixed(1) ?? 'never'} s), ${a.hits.length} hits (first ${a.hits[0]?.toFixed(1) ?? 'never'} s), pressed against something for ${a.pressed.toFixed(1)} s at most, walked ${a.walked.toFixed(0)} m, in one step at most ${a.asked} route questions and ${a.ground} ground queries, ends at (${a.ends.x.toFixed(1)}, ${a.ends.y.toFixed(1)}, ${a.ends.z.toFixed(1)})`;

describe('the Bandit King in the stream, and a player he has no way to', () => {
  it('the player on a piece of wall in the west: he comes up, goes where he has a line, and throws', () => {
    const a = play([-21.5, 7.21, -147.5], 30);
    console.log(told('the player in the west', a));
    expect(a.under, 's until he is under way').toBeLessThanOrEqual(4);
    expect(a.attacks[0], 'the first attack').toBeLessThanOrEqual(30);
    KING_TEST.stream = false;
    const b = play([-21.5, 7.21, -147.5], 30);
    console.log(told('the player in the west, the rule off', b));
    expect(b.under, 'the rule off: he stands').toBeGreaterThan(20);
    expect(b.attacks.length).toBe(0);
  }, T);

  it('the player down there with him: he fights where he stands, as without the rule', () => {
    const at: P3 = [20.5, 3.3, -121], a = play(at, 20);
    console.log(told('the player down there with him', a));
    KING_TEST.stream = false;
    const b = play(at, 20);
    console.log(told('the player down there with him, the rule off', b));
    expect(a.hits.length, 'hits').toBeGreaterThanOrEqual(3);
    expect(a).toEqual(b);
  }, T);
  it('a player on the bank whom he can hit from the stream: he does not leave his place before he has thrown', () => {
    const at: P3 = [27.5, 6, -127], a = play(at, 20, at, [21, 3, -127]);
    console.log(told('the player on the bank over him', a));
    KING_TEST.stream = false;
    const b = play(at, 20, at, [21, 3, -127]);
    console.log(told('the player on the bank over him, the rule off', b));
    expect(a.attacks.length, 'attacks').toBeGreaterThanOrEqual(b.attacks.length);
    expect(a.hits.length, 'hits').toBeGreaterThanOrEqual(b.hits.length);
  }, T);

  // (his place changes all the while, and no search for a way to him comes to an end)
  it.each([
    ['over the western roofs', [-21.5, 9.61, -155.5], [-21.5, 7.21, -147.5]], ['along the south wall', [-12, 9.5, -154.7], [12.5, 9.5, -154.7]], ['on the tower', [11.5, 15.01, -160.5], [14.5, 15.01, -157.5]],
  ] as [string, P3, P3][])('the player runs to and fro %s: he comes out all the same', (name, from, to) => {
    const a = play(from, 30, to);
    console.log(told(`the player runs ${name}`, a));
    expect(a.under, 's until he is under way').toBeLessThanOrEqual(4);
    expect(a.out, 's until he is out of the stream').toBeLessThanOrEqual(20);
    expect(a.pressed, 's at speed against a bank').toBeLessThanOrEqual(2);
    KING_TEST.stream = false;
    const b = play(from, 30, to);
    console.log(told(`the player runs ${name}, the rule off`, b));
    // (where a way leads to him, along the south wall, he comes out by himself: no later with the rule)
    expect(a.out, 's until he is out, against the rule off').toBeLessThanOrEqual(b.out + 0.5);
    // (from his court: no fewer attacks and no more running than without the rule)
    const d = play(from, 30, to, null);
    KING_TEST.stream = true;
    const c = play(from, 30, to, null);
    console.log(told(`the player runs ${name}, he from his court`, c), told('the rule off', d));
    expect(c.attacks.length, 'attacks from his court').toBeGreaterThanOrEqual(d.attacks.length);
    expect(c.walked, 'm from his court').toBeLessThanOrEqual(d.walked * 1.1 + 1);
  }, T);

  // (the ten places from which the audit saw him stand there for all of its 30 s)
  it.each([
    [-21.5, 7.21, -147.5], [-21.5, 7.21, -148.5], [-21.5, 8.31, -149.5], [-21.5, 8.31, -151.5], [-21.5, 9.61, -153.5], [-21.5, 9.61, -155.5],
    [11.5, 15.01, -157.5], [11.5, 15.01, -159.5], [11.5, 15.01, -160.5], [13, 15.01, -159],
  ] as P3[])('the player at (%f, %f, %f): he never stays in the stream', (...at) => {
    const a = play(at, 30);
    console.log(told(`the player at (${at.join(', ')})`, a));
    expect(a.under, 's until he is under way').toBeLessThanOrEqual(4);
    expect(a.out, 's until he is out of the stream').toBeLessThanOrEqual(20);
    expect(a.pressed, 's at speed against a bank').toBeLessThanOrEqual(2);
    expect(a.again, 's down there again (a way may lead through the moat)').toBeLessThanOrEqual(4);
    KING_TEST.stream = false;
    const b = play(at, 30);
    console.log(told(`the player at (${at.join(', ')}), the rule off`, b));
    expect(b.pressed, 'the rule off: he runs against the bank').toBeGreaterThan(2);
    expect(b.out, 'the rule off: he stays down there').toBe(Infinity);
  }, T);
});
