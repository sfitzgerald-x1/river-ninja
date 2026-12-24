// The Bandit King and a player near him behind a wall. Nearer than 6 m he went straight on, or to one of his camp's entrances, away from the player; past 6 m he asked for a
// way again and came back: to and fro on that circle, and no blow in 30 s. With no clear line to the player he now asks for a way however near he is.
// KING_TEST.walls switches the rule off: the old fault has to show there.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EnemySpawn, Level } from '../../core/contract';
import { distXZ, type Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { KING_TEST, type KingAttack } from './king';
import { setupReal } from './kingkit';

const T = 600_000;
type P3 = readonly [number, number, number];
let built: { level: Level; king: EnemySpawn } | null = null;
/** The journey, built once, and the King's own spawn in it (each world puts its enemies in the level's place). */
const journey = (): { level: Level; king: EnemySpawn } => {
  if (!built) {
    const level = buildJourney(1);
    built = { level, king: structuredClone(level.spawns.enemies.find((e) => e.boss === 'banditKing')!) };
  }
  return built;
};
afterEach(() => {
  KING_TEST.walls = true;
});

/** He has taken up the fight at his post, the player 3 m from him; `on`: the ground at a place. */
function begin() {
  const { level, king } = journey();
  const w = setupReal([structuredClone(king)], { ...king.pos, x: king.pos.x + 3 }, level, 0, { henchmen: false, check: false, autoRespawn: false });
  const k = w.king(), ph = w.sim.physics;
  const on = ([x, y, z]: P3): Vec3 => ({ x, y: ph.groundHeight(x, z, y + 0.4).y + 0.001, z });
  for (let i = 0; i < 180 && !k.bossInfo().engaged; i++) w.step();
  expect(k.bossInfo().engaged, 'he has taken up the fight').toBe(true);
  const put = (at: Vec3): void => {
    Object.assign(k.pos, at);
    Object.assign(k.vel, { x: 0, y: 0, z: 0 });
  };
  /** One step with the player held at `at`, whole; true: a blow has landed. */
  const step = (at: Vec3): boolean => {
    const p = w.player;
    Object.assign(p.pos, at);
    Object.assign(p.vel, { x: 0, y: 0, z: 0 });
    p.health.hp = p.health.max;
    w.step();
    return p.health.hp < p.health.max;
  };
  return { w, k, ph, on, put, step, post: king.pos };
}

interface Play {
  /** each warning: when (s), of which attack, and whether a blow landed before the next one */
  tells: { t: number; attack: KingAttack | null; lands: boolean }[];
  /** s of each blow that lands */
  hits: number[];
  /** s, the longest stretch without one */
  dry: number;
  walked: number;
  /** the square metre he stands on longest, for how long (s), and how far from the player */
  stands: { at: Vec3; secs: number; off: number };
  /** s until his middle is first east of the inner face of his east wall (x 15; never: Infinity) */
  through: number;
  /** a clear line to the player at the start, 1 m over their feet */
  clear: boolean;
  /** where he is after each step */
  track: Vec3[];
}
/** Both are put where the row wants them (`king` null: his post); the player is held there. `asked` counts the steps on which the rule was asked. */
function play(player: P3, king: P3 | null, secs: number, asked?: { n: number; walled: number }): Play {
  const { w, k, ph, on, put, step, post } = begin();
  const at = on(player);
  put(on(king ?? [post.x, post.y, post.z]));
  const rule = asked ? vi.spyOn(k as unknown as { walledOff(ctx: unknown, goal: Vec3): boolean }, 'walledOff') : null;
  const out: Play = {
    tells: [], hits: [], dry: 0, walked: 0, stands: { at: { ...k.pos }, secs: 0, off: 0 }, through: Infinity, track: [],
    clear: ph.lineOfSight({ x: k.pos.x, y: k.pos.y + 1, z: k.pos.z }, { x: at.x, y: at.y + 1, z: at.z }),
  };
  const squares = new Map<string, { n: number; at: Vec3 }>();
  let telling = false, dry = 0, last = { ...k.pos };
  for (let i = 0; i < secs * 60; i++) {
    if (i % 30 === 0) k.notice(w.ctx(), { ...at }, 'group');
    const hit = step(at), t = i / 60, tell = k.view().telegraph !== undefined;
    // (a blow counts for the warning before this step's)
    if (hit) {
      out.hits.push(t);
      if (out.tells.length) out.tells[out.tells.length - 1].lands = true;
    }
    if (tell && !telling) out.tells.push({ t, attack: k.debugInfo().attack, lands: false });
    telling = tell;
    dry = hit ? 0 : dry + 1 / 60;
    out.dry = Math.max(out.dry, dry);
    out.walked += distXZ(last, k.pos);
    last = { ...k.pos };
    out.track.push(last);
    if (k.pos.x > 15) out.through = Math.min(out.through, t);
    const key = `${Math.round(k.pos.x)},${Math.round(k.pos.z)}`, s = squares.get(key) ?? { n: 0, at: last };
    squares.set(key, { n: s.n + 1, at: last });
  }
  for (const s of squares.values()) if (s.n / 60 > out.stands.secs) out.stands = { at: s.at, secs: s.n / 60, off: distXZ(s.at, at) };
  if (asked && rule) {
    asked.n = rule.mock.calls.length;
    asked.walled = rule.mock.results.filter((r) => r.value === true).length;
    rule.mockRestore();
  }
  return out;
}
const P = (p: Vec3): string => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
const told = (name: string, a: Play): string =>
  `[king walled] ${name}: ${a.hits.length} blows land (first ${a.hits[0]?.toFixed(1) ?? 'never'} s), at most ${a.dry.toFixed(1)} s without one, ${a.tells.length} warnings, walked ${a.walked.toFixed(0)} m, stands longest at ${P(a.stands.at)}, ${a.stands.secs.toFixed(1)} s, ${a.stands.off.toFixed(1)} m off`;

const STARTS = { 'his post': null, 'the stream': [17.93, 3.3, -116.3], 'the west': [-8, 6, -133] } as const satisfies Record<string, P3 | null>;
type Start = keyof typeof STARTS;

describe('the Bandit King and a player near him behind a wall of his court', () => {
  // the player's place, the King's start, and whether no blow landed from there before the rule (measured; from the stream he had 1 at (3.0, -116.4) and 10 at (-3.5, -157.5))
  it.each([
    [[10.5, 6.01, -125.5], 'his post', true], [[10.5, 6.01, -125.5], 'the west', true],
    [[-5.5, 6, -157.5], 'his post', true], [[-5.5, 6, -157.5], 'the stream', true],
    [[4.5, 6, -157.5], 'his post', true], [[4.5, 6, -157.5], 'the stream', true],
    [[-17.5, 6, -127.5], 'his post', true], [[-17.5, 6, -127.5], 'the stream', true],
    [[3, 6, -116.4], 'his post', true], [[3, 6, -116.4], 'the stream', false],
    [[-21.5, 6, -135.5], 'the west', true], [[-21.5, 6, -135.5], 'the stream', true],
    [[-3.5, 6, -157.5], 'the west', true], [[-3.5, 6, -157.5], 'the stream', false],
  ] as [P3, Start, boolean][])('the player at %j, he from %s: he comes round the wall and strikes', (at, start, none) => {
    const name = `the player at (${at[0]}, ${at[2]}), he from ${start}`;
    const a = play(at, STARTS[start], 30);
    console.log(told(name, a));
    if (none) {
      KING_TEST.walls = false;
      const b = play(at, STARTS[start], 30);
      console.log(told(`${name}, the rule off`, b));
      expect(b.hits.length, 'the rule off: no blow lands').toBe(0);
    }
    expect(a.hits.length, 'blows that land').toBeGreaterThanOrEqual(8);
  }, T);
});

describe('the Bandit King and a player outside the breach in his east wall', () => {
  // (the wall stands at x 15 to 16.2, the breach is z -134 to -129)
  // (NOT CURED by this rule: the player at (16.86, 5.21, -135.56). On his way he counts the breach's middle as reached from 1.2 m away, heads straight for the player and
  //  catches on the wall's end. That takes a rule of its own for when a point of his way is behind him)
  it.each([[16.8, 5.3, -134.91], [17, 5, -128]] as P3[])('the player at (%f, %f, %f): he comes out through it and strikes', (...at) => {
    const a = play(at, null, 40);
    // (the player stands still: a charge that does not land could not)
    const vain = a.tells.filter((q) => q.attack === 'charge' && !q.lands && q.t < a.through);
    console.log(`${told(`outside at (${at.join(', ')})`, a)}; out after ${a.through.toFixed(1)} s, ${vain.length} charges in vain before that`);
    expect(vain.length, 'charges in vain before he is through').toBeLessThanOrEqual(1);
    expect(a.hits.length, 'blows that land').toBeGreaterThanOrEqual(3);
    KING_TEST.walls = false;
    const b = play(at, null, 40);
    console.log(told(`outside at (${at.join(', ')}), the rule off`, b));
    expect(b.hits.length, 'the rule off: no blow lands').toBe(0);
  }, T);
});

describe('what stays as it was', () => {
  // (with both inside the court his camp fight goes on without the rule; a step outside it the rule is in force, and has nothing to say)
  it.each([
    ['in the court', [8, 6, -134], [4, 6, -134]],
    ['a step outside it, before the north breach', [-1, 6, -124.6], [-1, 6, -128.6]],
  ] as [string, P3, P3][])('open ground, the player 4 m from him, %s: step for step', (name, player, king) => {
    const asked = { n: 0, walled: 0 };
    const a = play(player, king, 20, asked);
    KING_TEST.walls = false;
    const b = play(player, king, 20);
    console.log(`${told(`open ground ${name}`, a)}; the rule was asked ${asked.n} times`, told('the rule off', b));
    expect(a.clear, 'a clear line').toBe(true);
    expect(asked.walled, 'steps on which he took him for walled off').toBe(0);
    expect(a.hits.length, 'blows that land').toBeGreaterThan(0);
    expect(a).toEqual(b);
  }, T);

  /** Twelve charges at a player who steps aside as each begins: how many end in the wall. */
  const lure = (his: P3, bait: P3, aside: P3): { charges: number; stuns: number; walked: number } => {
    const { k, on, put, step } = begin();
    const from = on(his), at = on(bait), off = on(aside), stuns = k.wallStunCount;
    let charges = 0, walked = 0;
    for (let round = 0; round < 12; round++) {
      put(from);
      let gone = false;
      for (let i = 0; i < 30 * 60; i++) {
        const last = { ...k.pos };
        step(gone ? off : at);
        walked += distXZ(last, k.pos);
        const state = k.debugInfo().state;
        if (state === 'charge' && !gone) {
          gone = true;
          charges++;
        }
        if (state !== 'approach') continue;
        if (gone) break; // his charge, and the stun or the pause after it, are over
        if (distXZ(k.pos, at) < 4) put(from); // (too near to charge, he struck otherwise: again from the start)
      }
    }
    return { charges, stuns: k.wallStunCount - stuns, walked };
  };
  // (the west: both in the court. The east: the player 0.1 m over the court's edge, where the rule is in force)
  it.each([
    ['the palisade in the west', [-3.5, 6, -136], [-13.9, 6, -136], [-8, 6, -130]],
    ['the fort\'s wall in the east', [4, 6, -137], [14.5, 6, -137], [14.5, 6, -131]],
  ] as [string, P3, P3, P3][])('lured into %s: as many of his charges end in it as before', (name, his, bait, aside) => {
    const a = lure(his, bait, aside);
    KING_TEST.walls = false;
    const b = lure(his, bait, aside);
    console.log(`[king walled] lured into ${name}: ${a.stuns} of ${a.charges} charges end in the wall, walked ${a.walked.toFixed(0)} m; the rule off: ${b.stuns} of ${b.charges}, ${b.walked.toFixed(0)} m`);
    expect(a.charges, 'charges').toBe(12);
    expect(b.charges, 'charges, the rule off').toBe(12);
    expect(a.stuns, 'charges that end in the wall').toBeGreaterThanOrEqual(1);
    expect(a.stuns, 'as many as with the rule off').toBe(b.stuns);
  }, T);
});
