// The engine as it will be once the next sounds have files: here every sound is made.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CharacterView, GameEvents, Level } from '../core/contract';
import { EventBus } from '../core/events';
import { v3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { terrainFromFn } from '../core/terrain';
import { makeTestLevel } from '../core/testLevel';
import { Engine } from './engine';
import { FakeContext, camera, fakeBrowser, type FakeNode } from './fakeAudio.testkit';
import { createAudio, type GameAudio } from './index';
import { GLIDE, LASTING } from './lasting';
import type { Cue } from './listen';
import { createSettings } from './settings';
import { SOUNDS, SOUND_NAMES, type LastingName, type SoundName } from './sounds';

vi.mock('./sounds', async (original) => {
  const real = await original<typeof import('./sounds')>();
  const all = Object.fromEntries(Object.entries(real.SOUNDS).map(([n, s]) => [n, { ...s, made: true, versions: 2, like: n === 'hit-body-heavy' ? 'hit-body' : undefined }])); // (whatever is chosen by now)
  return { ...real, SOUNDS: all, SOUND_NAMES: Object.keys(all) };
});
const WARNINGS = (Object.keys(SOUNDS) as SoundName[]).filter((n) => SOUNDS[n].first);

const ME = 1;
const DT = 1 / 60;
let done: (() => void)[] = [];
beforeEach(() => fakeBrowser((n, v) => vi.stubGlobal(n, v), SOUND_NAMES));
afterEach(() => {
  for (const fn of done) fn();
  done = [];
  vi.unstubAllGlobals();
});

/** An engine that runs. Without a seed: as the game has it. `takes`: of every version. */
async function engine(seed?: number, takes = 1) {
  fakeBrowser((n, v) => vi.stubGlobal(n, v), SOUND_NAMES, undefined, takes);
  const e = new Engine(createSettings(), null, seed);
  done.push(() => e.dispose());
  e.arm();
  e.load();
  window.dispatchEvent(new Event('click'));
  await vi.waitFor(() => expect(e.ready).toBe(true));
  return { e, ctx: FakeContext.all[0] };
}
const cue = (name: SoundName, owner: number, more: Partial<Cue> = {}): Cue => ({ name, x: 0, y: 0, z: 3, owner, own: false, gain: 1, speed: 1, after: 0, ...more });

describe('no sound twice the same', () => {
  /** So many plays, each after the end of the one before: which take, how fast, how loud (dB). */
  async function plays(name: SoundName, count: number, takes: number, seed?: number) {
    const { e, ctx } = await engine(seed, takes);
    const list: { take: number; speed: number; db: number }[] = [];
    for (let i = 0; i < count; i++) {
      ctx.currentTime += 5;
      e.play(cue(name, 10 + (i % 3))); // (over all owners)
      expect(ctx.sources).toHaveLength(i + 1);
      const s = ctx.sources[i];
      list.push({ take: (s.buffer as { nth: number }).nth, speed: s.playbackRate.value, db: 20 * Math.log10(s.to!.gain.value) });
    }
    return list;
  }

  it.each([1, 2, 77])('200 plays of five takes, seed %i: none twice in a row, none as the one before the last, all five used', async (seed) => {
    const all = (await plays('foe-swing', 200, 5, seed)).map((p) => p.take);
    for (let i = 1; i < all.length; i++) expect(all[i], `play ${i}`).not.toBe(all[i - 1]);
    for (let i = 2; i < all.length; i++) expect(all[i], `play ${i}`).not.toBe(all[i - 2]);
    expect(new Set(all).size).toBe(5);
    // (and no fixed round of them: the one three before comes back now and then, and now and then it does not)
    const back = all.filter((t, i) => i > 2 && t === all[i - 3]).length;
    expect(back).toBeGreaterThan(30);
    expect(back).toBeLessThan(110);
  });

  it('four takes keep the same rule; of three only the last one is barred, of two they alternate, and one is played again', async () => {
    const four = (await plays('foe-swing', 200, 4, 5)).map((p) => p.take);
    for (let i = 2; i < four.length; i++) expect([four[i - 1], four[i - 2]]).not.toContain(four[i]);
    expect(new Set(four).size).toBe(4);
    const three = (await plays('foe-swing', 200, 3, 5)).map((p) => p.take);
    for (let i = 1; i < three.length; i++) expect(three[i]).not.toBe(three[i - 1]);
    expect(three.some((t, i) => i > 1 && t === three[i - 2])).toBe(true);
    const two = (await plays('foe-swing', 20, 2, 5)).map((p) => p.take);
    for (let i = 1; i < two.length; i++) expect(two[i]).not.toBe(two[i - 1]);
    expect(new Set((await plays('foe-swing', 5, 1, 5)).map((p) => p.take)).size).toBe(1);
  });

  it('pitch within 6 % for an enemy and 3 % for his sword, loudness within 2 dB, each up and down and well spread', async () => {
    for (const [name, vary] of [['bow-release', 0.06], ['sword-swish', 0.03]] as const) {
      const all = await plays(name, 200, 5, 3);
      for (const [what, values, most] of [['pitch', all.map((p) => p.speed - 1), vary], ['loudness', all.map((p) => p.db), 2]] as const) {
        expect(Math.max(...values.map(Math.abs)), `${name}: ${what}`).toBeLessThanOrEqual(most + 1e-9);
        for (const side of [1, -1]) {
          expect(values.filter((v) => v * side > most * 0.5).length, `${name}: ${what}, far to one side`).toBeGreaterThan(25);
          expect(Math.max(...values.map((v) => v * side)), `${name}: ${what}, near the bound`).toBeGreaterThan(most * 0.9);
        }
      }
    }
  });

  it('a real recording is played at its own speed; only its loudness changes', async () => {
    for (const name of ['warn-heavy', 'foe-swing', 'heavy-step-earth', 'berserker-roar'] as const) {
      const all = await plays(name, 40, 3, 3);
      expect(new Set(all.map((p) => p.speed)), name).toEqual(new Set([1]));
      expect(new Set(all.map((p) => p.db)).size, name).toBeGreaterThan(30);
    }
  });

  it('two visits begin differently; the same seed begins the same', async () => {
    const begin = async (seed?: number) => JSON.stringify(await plays('warn-light', 12, 5, seed));
    expect(await begin()).not.toBe(await begin());
    expect(await begin(9)).toBe(await begin(9));
    expect(await begin(9)).not.toBe(await begin(10));
  });

  it('a volley: the first ball at its own loudness, each that the same sorcerer lets go right after another 6 dB softer; not another one’s, not the next three', async () => {
    const heard = async (list: [after: number, owner: number][]): Promise<number[]> => {
      const { e, ctx } = await engine(3, 5);
      return list.map(([after, owner], i) => {
        ctx.currentTime += after;
        e.play(cue('fireball', owner));
        expect(ctx.sources).toHaveLength(i + 1);
        return 20 * Math.log10(ctx.sources[i].to!.gain.value);
      });
    };
    // (each play is up to 2 dB off, and always the same with this seed: so the same list with everybody a stranger is what they are held against)
    const times = [5, 0.15, 0.15, 0.35, 0.15, 0.1];
    const his = await heard(times.map((s, i) => [s, i === 5 ? 21 : 20])), strangers = await heard(times.map((s, i) => [s, 30 + i]));
    his.forEach((db, i) => expect(db - strangers[i], `ball ${i + 1}`).toBeCloseTo([0, -6, -6, 0, -6, 0][i], 6));
  });

  it('a volley is his own: the second sorcerer’s next ball is softer too, though his first was one with the other’s', async () => {
    const last = async (owners: [number, number, number]): Promise<number> => {
      const { e, ctx } = await engine(3, 5);
      ctx.currentTime += 5;
      e.play(cue('fireball', owners[0]));
      e.play(cue('fireball', owners[1]));
      ctx.currentTime += 0.15;
      e.play(cue('fireball', owners[2]));
      expect(ctx.sources, 'the first two are one').toHaveLength(2);
      return 20 * Math.log10(ctx.sources[1].to!.gain.value);
    };
    const stranger = await last([20, 21, 22]);
    expect((await last([20, 21, 21])) - stranger).toBeCloseTo(-6, 6);
    expect((await last([20, 21, 20])) - stranger).toBeCloseTo(-6, 6);
  });

  it('two warnings of one moment are one only if it lasts as long as each of them warns', async () => {
    for (const [first, second, sounds] of [[0.2, 2.2, 2], [2.2, 0.2, 1], [1.2, 1.2, 1], [1.2, 1.25, 1]] as const) {
      const { e, ctx } = await engine(3, 5);
      ctx.currentTime += 5;
      e.play(cue('cast-charge', 20, { ends: first }));
      e.play(cue('cast-charge', 21, { ends: second }));
      expect(ctx.sources, `${first} s and ${second} s`).toHaveLength(sounds);
      e.hush(20); // (the first is called off: the second warns on, to its own end)
      const his = ctx.sources.at(-1)!;
      expect(his.stopped, `${first} s and ${second} s`).toBe(false);
      expect((3 - his.offset) / his.playbackRate.value, 'the test’s takes are 3 s long').toBeGreaterThan(second - 0.08);
    }
  });

  it('a voice that has given its place away stands for nobody', async () => {
    const { e, ctx } = await engine(3, 5);
    const loud = (Object.keys(SOUNDS) as SoundName[]).filter((n) => !SOUNDS[n].first && !(LASTING as readonly SoundName[]).includes(n) && n !== 'roll' && n !== 'jump');
    ctx.currentTime += 5;
    // as many as may sound at once, the last of them the softest
    let k = 0;
    while (ctx.sources.length < 23) e.play(cue(loud[k % loud.length], 100 + k, { gain: 50, after: 0.1 * Math.floor(k++ / loud.length) }));
    e.play(cue('roll', 1, { gain: 0.001 }));
    expect(ctx.sources).toHaveLength(24);
    ctx.currentTime += 0.02;
    e.play(cue('jump', 2, { gain: 50 }));
    expect(ctx.sources, 'it takes the softest one’s place').toHaveLength(25);
    expect(ctx.sources[23].stopped).toBe(true);
    ctx.currentTime += 0.02;
    e.play(cue('roll', 3, { gain: 50 }));
    expect(ctx.sources, 'and the same sound of somebody else is heard').toHaveLength(26);
  });

  it('createAudio hands its seed on', async () => {
    const run = async (seed: number) => {
      fakeBrowser((n, v) => vi.stubGlobal(n, v), SOUND_NAMES, undefined, 5);
      const lv = makeTestLevel(), events = new EventBus<GameEvents>();
      const audio = createAudio({ events, level: lv, physics: new PhysicsWorld(lv), playerId: () => ME, seed });
      done.push(() => audio.dispose());
      audio.load();
      window.dispatchEvent(new Event('click'));
      await vi.waitFor(() => expect(audio.ready).toBe(true));
      const ctx = FakeContext.all[0];
      for (let i = 0; i < 8; i++) {
        ctx.currentTime += 5;
        events.emit('jump', { id: ME, pos: v3(), kind: 'ground' });
      }
      return JSON.stringify(ctx.sources.map((s) => s.playbackRate.value));
    };
    expect(await run(4)).toBe(await run(4));
    expect(await run(4)).not.toBe(await run(5));
  });
});

describe('two of one sound', () => {
  it('that begin within 80 ms are one, also of two enemies; 90 ms apart they are two', async () => {
    const { e, ctx } = await engine(1);
    e.play(cue('warn-light', 10));
    ctx.currentTime = 0.07;
    e.play(cue('warn-light', 11));
    e.play(cue('warn-light', 10));
    expect(ctx.sources).toHaveLength(1);
    e.play(cue('warn-heavy', 11));
    expect(ctx.sources, 'another sound').toHaveLength(2);
    ctx.currentTime = 0.09;
    e.play(cue('warn-light', 11));
    expect(ctx.sources).toHaveLength(3);
  });

  it('his own and an enemy’s are two in the same moment, whoever comes first', async () => {
    for (const mine of [0, 1]) {
      const { e, ctx } = await engine(1);
      for (const i of [0, 1]) e.play(cue('step-earth', i === mine ? ME : 10, { own: i === mine }));
      expect(ctx.sources).toHaveLength(2);
    }
  });

  it('whose it is counts, not where it sounds: he strikes and is struck, both at his body', async () => {
    const { e, ctx } = await engine(1);
    e.play(cue('hit-body', ME, { own: true, his: true }));
    e.play(cue('hit-body', 10, { own: true, his: false }));
    expect(ctx.sources).toHaveLength(2);
    e.play(cue('hit-body', 11, { own: false, his: false }));
    expect(ctx.sources).toHaveLength(2);
  });

  it('who warp in the same moment are heard each in his place, three at most and the nearest, and the player’s own always', async () => {
    const { e, ctx } = await engine(1);
    const at = (owner: number, z: number) => e.play(cue('phase-in', owner, { z, gain: 2 }));
    at(10, 20);
    at(11, 4);
    expect(ctx.sources, 'not one').toHaveLength(2);
    at(11, 12); // (one who shows himself at two gates at once)
    expect(ctx.sources).toHaveLength(3);
    at(12, 25);
    expect(ctx.sources, 'the farthest is not heard').toHaveLength(3);
    at(13, 6);
    expect(ctx.sources).toHaveLength(4);
    expect(ctx.sources.map((s) => s.stopped), 'a nearer one takes the place of the farthest').toEqual([true, false, false, false]);
    e.play(cue('phase-in', ME, { own: true }));
    expect(ctx.sources).toHaveLength(5);
  });

  it('his own arrival has its place when all are taken, by whomever, and he gets one', async () => {
    const LOUD: SoundName[] = ['hit-body', 'blade-on-blade', 'land-hard', 'shuriken-wood', 'gate-shut', 'breath-burst'];
    const full = async (before: boolean) => {
      const { e, ctx } = await engine(1);
      if (before) e.play(cue('phase-in', ME, { own: true, after: 0.1 }));
      for (let k = 0; k < 6; k++) for (const n of LOUD) e.play(cue(n, 100 + k, { gain: 100, after: k * 0.1 }));
      return { e, ctx };
    };
    const one = await full(true);
    const mine = one.ctx.sources[0];
    for (const z of [3, 4, 5]) one.e.play(cue('phase-in', 10 + z, { z, gain: 1000 }));
    one.e.arrive([1, 2, 3].map((x) => cue('phase-in', 20, { x, gain: 1000 })));
    expect(mine.stopped, 'it still waits, and nobody takes it').toBe(false);
    const two = await full(false);
    const count = two.ctx.sources.length;
    two.e.play(cue('phase-in', ME, { own: true, after: 0.1 }));
    expect(two.ctx.sources, 'all places are taken by louder ones').toHaveLength(count + 1);
  });

  it('a feint: all its portals are heard, equally loud, or none is, and they count as one', async () => {
    const feint = (e: Engine, owner: number, z = 6) => e.arrive([-4, 0, 4].map((x) => cue('phase-in', owner, { x, z, gain: 2 })));
    const { e, ctx } = await engine(1);
    e.play(cue('phase-in', 10, { z: 3, gain: 2 })); // (a wisp has just risen near by)
    ctx.currentTime += 0.1;
    feint(e, 11);
    expect(ctx.sources).toHaveLength(4);
    expect(ctx.sources.some((s) => s.stopped)).toBe(false);
    const loud = ctx.sources.slice(1).map((s) => s.to!.gain.value);
    expect(new Set(loud).size, 'one is as loud as the other, however far it is').toBe(1);
    e.play(cue('phase-in', 12, { z: 4, gain: 2 }));
    expect(ctx.sources, 'the third warp, not the fifth').toHaveLength(5);
    e.play(cue('phase-in', 13, { z: 3, gain: 8 }));
    expect(ctx.sources, 'a fourth, nearer').toHaveLength(6);
    const gone = ctx.sources.slice(1, 4).map((s) => s.stopped);
    expect(new Set(gone).size, 'the feint goes whole or stays whole').toBe(1);
    expect(ctx.sources.slice(0, 5).filter((s) => s.stopped)).toHaveLength(gone[0] ? 3 : 1);
    const far = await engine(1);
    for (const z of [3, 3.5, 4]) far.e.play(cue('phase-in', 20 + z, { z, gain: 2 }));
    feint(far.e, 11, 28);
    expect(far.ctx.sources, 'farther than three others: none of the three').toHaveLength(3);
  });

  it('a warp carries: far away it loses 3 dB and no more, but the nearest are heard first all the same', async () => {
    const loud = async (z: number) => { const { e, ctx } = await engine(1); e.play(cue('phase-out', 10, { z })); return ctx.sources[0].to!.gain.value; };
    const near = await loud(3), far = await loud(28);
    expect(20 * Math.log10(near / far)).toBeCloseTo(3.1, 1);
    const { e, ctx } = await engine(1);
    for (const z of [28, 26, 24]) e.play(cue('phase-out', z, { z }));
    expect(ctx.sources).toHaveLength(3);
    e.play(cue('phase-out', 9, { z: 9 }));
    expect(ctx.sources, 'the nearer one is heard for one of them').toHaveLength(4);
    e.play(cue('phase-out', 29, { z: 29 }));
    expect(ctx.sources, 'the farther one is not').toHaveLength(4);
  });

  it.each(['phase-out', 'phase-in'] as const)('%s: the nearest three, however the dice fall', async (name) => {
    for (let seed = 1; seed <= 40; seed++) {
      const { e, ctx } = await engine(seed);
      for (const z of [19.5, 19, 18]) e.play(cue(name, z * 2, { z }));
      e.play(cue(name, 99, { z: 21 }));
      expect(ctx.sources, `${seed}: 21 m against 19.5`).toHaveLength(3);
      e.play(cue(name, 98, { z: 17 }));
      expect(ctx.sources, `${seed}: 17 m against them`).toHaveLength(4);
    }
  });

  it('when only two places are left, a feint is silent; a louder sound takes no single portal of one', async () => {
    const { e, ctx } = await engine(1);
    const fill = (n: number) => { for (let k = 0; ctx.sources.length < n; k++) e.play(cue((['hit-body', 'blade-on-blade', 'land-hard', 'shuriken-wood', 'gate-shut', 'breath-burst'] as const)[k % 6], 100 + k, { gain: 100, after: Math.floor(k / 6) * 0.1 })); };
    fill(22);
    e.arrive([1, 2, 3].map((x) => cue('phase-in', 11, { x })));
    expect(ctx.sources).toHaveLength(22);
    const two = await engine(1);
    two.e.arrive([1, 2, 3].map((x) => cue('phase-in', 11, { x })));
    for (let k = 0; k < 30; k++) two.e.play(cue((['hit-body', 'blade-on-blade', 'land-hard', 'shuriken-wood', 'gate-shut', 'breath-burst'] as const)[k % 6], 100 + k, { gain: 100, after: Math.floor(k / 6) * 0.1 }));
    expect(two.ctx.sources.slice(0, 3).map((s) => s.stopped)).toEqual([false, false, false]);
  });

  it('one that waits counts from when it begins', async () => {
    const { e, ctx } = await engine(1);
    e.play(cue('petal-wave', 10, { after: 1 }));
    e.play(cue('petal-wave', 11));
    expect(ctx.sources, 'asked for in the same moment, and a second apart').toHaveLength(2);
    ctx.currentTime = 0.95;
    e.play(cue('petal-wave', 12));
    expect(ctx.sources, '50 ms before the one that waits').toHaveLength(2);
    ctx.currentTime = 0.5;
    e.play(cue('petal-wave', 13, { after: 0.55 }));
    expect(ctx.sources, 'asked for half a second later, 50 ms after it').toHaveLength(2);
    e.play(cue('petal-wave', 14, { after: 0.6 }));
    expect(ctx.sources).toHaveLength(3);
  });

  it('one that is to end in time counts from where that makes it begin', async () => {
    const { e, ctx } = await engine(1);
    e.play(cue('cast-charge', 10, { ends: 5 })); // (3 s long: it waits two)
    e.play(cue('cast-charge', 11, { ends: 1 }));
    expect(ctx.sources).toHaveLength(2);
    e.play(cue('cast-charge', 12, { ends: 1 }));
    expect(ctx.sources, 'as the second').toHaveLength(2);
    e.play(cue('cast-charge', 13, { ends: 2 }));
    expect(ctx.sources, 'the second would be over a second too early').toHaveLength(3);
  });
});

describe('a roar', () => {
  const DOWN = 10 ** (-12 / 20);
  /** What its gain was told after it began. */
  const told = (n: FakeNode) => n.to!.gain.calls.slice(1);

  // (7.3: there the sum of the two times is a hair more than 1.5 s off, at 10 it is not)
  it.each([10, 7.3])('begins 1.5 s after the last one, and one that would have to wait longer is dropped (at %s s)', async (t) => {
    const { e, ctx } = await engine(1);
    ctx.currentTime = t;
    e.play(cue('berserker-roar', 1));
    e.play(cue('berserker-roar', 2));
    expect(ctx.sources).toHaveLength(2);
    expect(ctx.sources[0].when).toBe(0);
    expect(ctx.sources[1].when).toBeCloseTo(t + 1.5);
    e.play(cue('berserker-roar', 3));
    ctx.currentTime = t + 1;
    e.play(cue('berserker-roar', 4));
    expect(ctx.sources, 'it would wait 2 s').toHaveLength(2);
    ctx.currentTime = t + 1.6;
    e.play(cue('berserker-roar', 5));
    expect(ctx.sources[2].when).toBeCloseTo(t + 3);
    ctx.currentTime = t + 5;
    e.play(cue('berserker-roar', 6));
    expect(ctx.sources[3].when, 'long after the last one: at once').toBe(0);
  });

  it('does not begin while a warning sounds, and one so dropped keeps the next from nothing', async () => {
    const { e, ctx } = await engine(1);
    ctx.currentTime = 10;
    e.play(cue('warn-light', 9)); // (3 s long)
    ctx.currentTime = 12.5;
    e.play(cue('berserker-roar', 1));
    expect(ctx.sources).toHaveLength(1);
    ctx.currentTime = 13.5;
    e.play(cue('berserker-roar', 2));
    expect(ctx.sources).toHaveLength(2);
    expect(ctx.sources[1].when).toBe(0);
  });

  it('that sounds is turned down by 12 dB as a warning begins, and by the next warning no further', async () => {
    const { e, ctx } = await engine(1);
    ctx.currentTime = 10;
    e.play(cue('berserker-roar', 1));
    const [roar] = ctx.sources, full = roar.to!.gain.value;
    e.play(cue('foe-swing', 9));
    expect(told(roar), 'a swing is no warning').toEqual([]);
    ctx.currentTime = 10.5;
    e.play(cue('warn-light', 9));
    expect(told(roar)).toEqual([{ how: 'target', to: expect.closeTo(full * DOWN), at: 10.5, glide: 0.03 }]);
    ctx.currentTime = 10.8;
    e.play(cue('warn-heavy', 8));
    expect(told(roar)).toHaveLength(1);
    expect(roar.stopped).toBe(false);
  });

  it('that still waits is called off by a warning', async () => {
    const { e, ctx } = await engine(1);
    ctx.currentTime = 10;
    e.play(cue('berserker-roar', 1));
    e.play(cue('berserker-roar', 2));
    ctx.currentTime = 10.5;
    e.play(cue('warn-light', 9));
    const [sounds, waits] = ctx.sources;
    expect([sounds.stopped, waits.stopped]).toEqual([false, true]);
    expect(waits.stopAt, 'it never begins').toBeLessThan(waits.when);
    e.play(cue('petal-wave', 1));
    expect(ctx.sources, 'who has shouted is heard with nothing generated').toHaveLength(3);
    e.play(cue('petal-wave', 2));
    expect(ctx.sources, 'who has not, is').toHaveLength(4);
  });

  it('that still waits never begins once the game is paused or its enemy dies, not even if it was about to', async () => {
    for (const how of ['pause', 'death'] as const) {
      const { e, ctx } = await engine(1);
      ctx.currentTime = 10;
      e.play(cue('berserker-roar', 1));
      e.play(cue('berserker-roar', 2));
      const waits = ctx.sources[1];
      ctx.currentTime = waits.when - 0.02;
      if (how === 'pause') e.frame(camera(), true);
      else e.hush(2, true);
      expect(waits.stopped, how).toBe(true);
      expect(waits.stopAt, how).toBeLessThan(waits.when);
      expect(waits.to!.gain.value, `${how}: and no gain is left`).toBe(0);
      expect(ctx.sources[0].stopped, `${how}: the one that sounds goes on`).toBe(false);
    }
  });

  it('is forgotten when the fight begins anew: none waits, none sounds on, nobody has shouted', async () => {
    const { e, ctx } = await engine(1);
    ctx.currentTime = 10;
    e.play(cue('berserker-roar', 1));
    e.play(cue('berserker-roar', 2));
    ctx.currentTime = 10.4;
    e.forget('all');
    expect(ctx.sources.map((s) => s.stopped)).toEqual([true, true]);
    e.play(cue('petal-wave', 1));
    expect(ctx.sources, 'he is heard at once').toHaveLength(3);
    e.play(cue('berserker-roar', 2));
    expect(ctx.sources[3].when, 'and the next shout waits for none').toBeLessThanOrEqual(10.4);
  });

  it('silences what is generated from its own beginning on, not while it waits', async () => {
    const { e, ctx } = await engine(1);
    ctx.currentTime = 10;
    e.play(cue('berserker-roar', 1));
    e.play(cue('berserker-roar', 2));
    const at = ctx.sources[1].when;
    ctx.currentTime = 10.2;
    e.play(cue('petal-wave', 2));
    expect(ctx.sources, 'before it').toHaveLength(3);
    e.play(cue('petal-wave', 2, { after: at - 10.2 + 0.5 }));
    expect(ctx.sources, 'asked for before it, to begin after it').toHaveLength(3);
    ctx.currentTime = at + 0.1;
    e.play(cue('petal-wave', 2));
    expect(ctx.sources).toHaveLength(3);
    ctx.currentTime = at + 2.1;
    e.play(cue('petal-wave', 2));
    expect(ctx.sources, 'two seconds later').toHaveLength(4);
  });

  it('called off while it waits, it keeps the next one from nothing: that has its place', async () => {
    const { e, ctx } = await engine(1);
    ctx.currentTime = 10;
    e.play(cue('berserker-roar', 1));
    e.play(cue('berserker-roar', 2));
    ctx.currentTime = 10.5;
    e.hush(2, true);
    expect(ctx.sources[1].stopped).toBe(true);
    e.play(cue('berserker-roar', 3));
    expect(ctx.sources).toHaveLength(3);
    expect(ctx.sources[2].when).toBeCloseTo(11.5);
  });

  it('that has been turned down fades from there, not from its full loudness', async () => {
    const { e, ctx } = await engine(1);
    ctx.currentTime = 10;
    e.play(cue('berserker-roar', 1));
    const [roar] = ctx.sources, full = roar.to!.gain.value;
    ctx.currentTime = 10.5;
    e.play(cue('warn-light', 9));
    ctx.currentTime = 10.53; // (one time constant into it)
    e.hush(1, true);
    const [set, ramp] = told(roar).slice(-2);
    expect(set).toMatchObject({ how: 'set', at: 10.53 });
    expect(set.to).toBeCloseTo(full * (DOWN + (1 - DOWN) * Math.exp(-1)));
    expect(ramp).toMatchObject({ how: 'ramp', to: 0 });
  });

  it('ends with his death, and with nothing else that ends what he has announced', async () => {
    const { e, ctx } = await engine(1);
    ctx.currentTime = 10;
    e.play(cue('berserker-roar', 1));
    e.hush(1);
    e.hush(2, true);
    expect(ctx.sources[0].stopped).toBe(false);
    e.hush(1, true);
    expect(ctx.sources[0].stopped).toBe(true);
  });

  it('that found no place has not roared: the next one need not wait for it', async () => {
    const { e, ctx } = await engine(1);
    ctx.currentTime = 10;
    for (let k = 0; k < 4; k++) { // (all 24 voices, each louder than a roar)
      for (const n of ['hit-body', 'blade-on-blade', 'land-hard', 'shuriken-wood', 'gate-shut', 'breath-burst'] as const) e.play(cue(n, 100 + k, { gain: 100 }));
      ctx.currentTime += 0.1;
    }
    expect(ctx.sources).toHaveLength(24);
    ctx.currentTime = 12.5;
    e.play(cue('berserker-roar', 1));
    expect(ctx.sources).toHaveLength(24);
    ctx.currentTime = 13.6; // (now they are over)
    e.play(cue('berserker-roar', 2));
    expect(ctx.sources).toHaveLength(25);
    expect(ctx.sources[24].when).toBe(0);
  });
});

describe('a warning', () => {
  const LOUD: SoundName[] = ['hit-body', 'blade-on-blade', 'land-hard', 'shuriken-wood', 'gate-shut', 'breath-burst'];
  /** All 24 voices, each louder than a far warning, within 0.4 s (two of one sound have to begin apart). */
  const fill = (e: Engine, ctx: FakeContext, from = 100) => [0, 1, 2, 3].forEach((k) => {
    LOUD.forEach((n) => e.play(cue(n, from + k, { own: true, gain: 4 })));
    ctx.currentTime += 0.1;
  });

  it('is there for all who announce something of their own', () => {
    expect([...WARNINGS].sort()).toEqual(['bow-draw', 'cast-charge', 'cast-light', 'petal-swell', 'ronin-draw', 'warn-heavy', 'warn-light']);
    for (const n of WARNINGS) expect(SOUNDS[n].calledOff, n).toBe(n.startsWith('warn-') ? undefined : 'always');
  });

  it.each(WARNINGS)('%s says that there is a fight', async (name) => {
    const { e, ctx } = await engine(1);
    const world = ctx.nodes[4 + 2 * 32]; // (after the limiter, the master, the two gains round the limiter and the voices)
    e.play(cue('sword-swish', 10));
    expect(world.gain.calls).toEqual([]);
    e.play(cue(name, 10));
    expect(world.gain.calls.map((c) => [c.how, +c.to.toFixed(2)])).toEqual([['target', 0.45]]);
  });

  it('takes a place when all are taken by louder sounds; another sound as soft does not', async () => {
    const { e, ctx } = await engine(1);
    fill(e, ctx);
    expect(ctx.sources).toHaveLength(24);
    e.play(cue('sword-swish', 5, { z: 20 }));
    expect(ctx.sources).toHaveLength(24);
    e.play(cue('warn-light', 5, { z: 60 }));
    expect(ctx.sources).toHaveLength(25);
    expect(ctx.sources[24].to).not.toBeNull();
    expect(ctx.sources.filter((s) => s.stopped)).toHaveLength(1);
  });

  it('is there twelve times at once, though the spare nodes run out', async () => {
    const { e, ctx } = await engine(1);
    fill(e, ctx);
    for (let i = 0; i < 12; i++) {
      if (i === WARNINGS.length) ctx.currentTime += 0.1;
      e.play(cue(WARNINGS[i % WARNINGS.length], 10 + i));
    }
    const warnings = ctx.sources.slice(24);
    expect(warnings).toHaveLength(12);
    for (const s of warnings) expect([s.stopped, s.to !== null]).toEqual([false, true]);
  });

  it('with warnings in all 32 places, the next one sounds and the oldest gives way; no warning goes while another sound plays', async () => {
    const { e, ctx } = await engine(1);
    fill(e, ctx);
    for (let i = 0; i < 32; i++) {
      if (i && i % WARNINGS.length === 0) ctx.currentTime += 0.1; // (eight in one tick of the audio clock)
      e.play(cue(WARNINGS[i % WARNINGS.length], 10 + i));
    }
    const others = ctx.sources.slice(0, 24), warnings = () => ctx.sources.slice(24);
    for (const s of others) expect(s.stopped).toBe(true);
    expect(warnings().map((s) => s.to !== null)).toEqual(Array(32).fill(true));
    ctx.currentTime += 0.1;
    e.play(cue('warn-heavy', 90));
    expect(warnings().map((s) => s.to !== null)).toEqual([false, ...Array(32).fill(true)]);
    ctx.currentTime += 0.1;
    e.play(cue('warn-heavy', 91));
    expect(warnings().map((s) => s.to !== null)).toEqual([false, false, ...Array(32).fill(true)]);
  });

  it('is not replaced by what comes after it', async () => {
    const { e, ctx } = await engine(1);
    for (let i = 0; i < 5; i++) {
      e.play(cue('warn-light', 10 + i, { z: 60 }));
      ctx.currentTime += 0.1;
    }
    fill(e, ctx);
    fill(e, ctx, 200);
    expect(ctx.sources.length).toBeGreaterThan(24);
    for (const s of ctx.sources.slice(0, 5)) expect([s.stopped, s.to !== null]).toEqual([false, true]);
  });

  it('comes from the full side and stays clear at 60 m', async () => {
    const { e, ctx } = await engine(1);
    e.play(cue('warn-light', 10, { x: 60, z: 0 }));
    const gain = ctx.sources[0].to!;
    expect(gain.to!.pan.value).toBeCloseTo(1);
    expect(gain.gain.value).toBeGreaterThan(0.27);
    e.play(cue('gate-shut', 10, { x: 30, z: 0 }));
    expect(ctx.sources[1].to!.to!.pan.value).toBeCloseTo(0.7);
    expect(ctx.sources[1].to!.gain.value).toBeLessThan(0.22);
  });

  it('and what comes later starts later', async () => {
    const { e, ctx } = await engine(1);
    ctx.currentTime = 4;
    e.play(cue('phase-out', ME));
    e.play(cue('phase-in', ME, { own: true, after: 0.1 }));
    expect(ctx.sources[0].when).toBe(0);
    expect(ctx.sources[1].when).toBeCloseTo(4.1);
  });
});

describe('what lasts', () => {
  /** A river, a waterfall and a camp fire on a plain, all near the middle. */
  const level = (): Level => ({
    ...makeTestLevel(),
    solids: [],
    terrain: terrainFromFn(-160, -160, 4, 81, 81, () => 0),
    rivers: [{ points: [{ x: -100, y: 12 }, { x: 100, y: 12 }], widths: [6, 6], surfaceY: [0, 0], flow: 1.4 }],
    falls: [{ lip: v3(-20, 8, 0), foot: v3(-20, 0, 0), dir: { x: 1, z: 0 }, halfWidth: 3, drop: 8 }],
    decor: [{ id: 1, kind: 'campfire', pos: v3(4, 0, 0), yaw: 0, scale: 1, seed: 1 }],
  });
  const FAR_OFF: [number, number, number] = [0, 0, 150];
  async function play() {
    const lv = level();
    const events = new EventBus<GameEvents>();
    const audio: GameAudio = createAudio({ events, level: lv, physics: new PhysicsWorld(lv), playerId: () => ME });
    done.push(() => audio.dispose());
    audio.load();
    window.dispatchEvent(new Event('click'));
    await vi.waitFor(() => expect(audio.ready).toBe(true));
    const ctx = FakeContext.all[0];
    /** The nodes of a lasting sound: made last, a gain and a pan each, after the one gain of the places. */
    const node = (n: LastingName): FakeNode => ctx.nodes.filter((q) => !ctx.sources.includes(q))[5 + 2 * 32 + 2 * LASTING.indexOf(n)];
    const go = (seconds: number, where: [number, number, number], me: Partial<CharacterView> = {}, paused = false) => {
      for (let i = 0; i < Math.round(seconds / DT); i++) {
        ctx.currentTime += DT;
        audio.frame(camera(...where), paused, { pos: v3(...where), ...me } as CharacterView);
      }
    };
    const loops = (n: LastingName) => ctx.sources.filter((s) => s.to === node(n));
    const begun = (n: LastingName) => audio.heard.filter((h) => h.name === n).length;
    return { audio, ctx, node, go, loops, begun, events };
  }

  it('goes round inside its margins, by the length the table gives', async () => {
    fakeBrowser((n, v) => vi.stubGlobal(n, v), SOUND_NAMES, 2.5);
    const { go, loops } = await play();
    await vi.waitFor(() => { go(0.2, FAR_OFF, { berserk: true }); expect(loops('berserk-on')).toHaveLength(1); });
    expect(loops('berserk-on')[0]).toMatchObject({ loop: true, loopStart: 0.15 });
    expect(loops('berserk-on')[0].loopEnd).toBeCloseTo(2.65);
  });

  it('a loop with a round is not read through for its onset; every other take is', async () => {
    fakeBrowser((n, v) => vi.stubGlobal(n, v), SOUND_NAMES, 2.5);
    let decoded = 0;
    let read = 0;
    vi.stubGlobal('AudioContext', class extends FakeContext {
      override decodeAudioData(): Promise<unknown> {
        decoded++;
        return Promise.resolve({ duration: 3, sampleRate: 1000, getChannelData: () => (read++, new Float32Array(3000).fill(0.1)) });
      }
    });
    await play();
    const here = SOUND_NAMES.filter((n) => !SOUNDS[n].file && !SOUNDS[n].garden), loops = here.filter((n) => (LASTING as readonly SoundName[]).includes(n)); // (this level has no seasons and no garden)
    await vi.waitFor(() => expect(decoded).toBe(here.length * 2)); // (two versions of each, one take)
    await new Promise((r) => setTimeout(r, 0));
    expect(read).toBe((here.length - loops.length) * 2);
  });

  it('a round that is longer than its file is not played, and the rest is', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    done.push(() => warn.mockRestore());
    fakeBrowser((n, v) => vi.stubGlobal(n, v), SOUND_NAMES, 2.9); // (of a file of 3 s)
    const { audio, ctx, go, loops } = await play();
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    go(1, FAR_OFF, { berserk: true });
    expect(loops('berserk-on')).toHaveLength(0);
    expect(audio.ready).toBe(true);
    expect(ctx.state).toBe('running');
  });

  it('the loops are fetched after the first file; as long as theirs is on its way all else is heard, and one that is needed begins when it comes', async () => {
    const real = globalThis.fetch as unknown as (u: string) => Promise<Response>, asked: string[] = [];
    let come = (): void => undefined;
    const later = new Promise<void>((r) => (come = r));
    vi.stubGlobal('fetch', async (u: string) => { asked.push(u.split('/').pop()!); if (u.includes('loops.')) await later; return real(u); });
    const { audio, ctx, go, loops, begun, events } = await play();
    await vi.waitFor(() => expect(asked).toEqual(['first.json', 'first.bin', 'loops.json', 'loops.bin']));
    go(1, FAR_OFF, { berserk: true });
    expect(loops('berserk-on')).toHaveLength(0);
    events.emit('chargeRelease', { ownerId: ME, pos: v3(), radius: 3, charge: 1 });
    expect(ctx.sources).toHaveLength(1);
    come();
    await vi.waitFor(() => { go(0.2, FAR_OFF, { berserk: true }); expect(loops('berserk-on')).toHaveLength(1); });
    expect(begun('berserk-on')).toBe(1);
    expect(audio.lasting['berserk-on']).toBe(1);
  });

  it('without the file of the loops everything else is heard', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    done.push(() => warn.mockRestore());
    const real = globalThis.fetch as unknown as (u: string) => Promise<Response>;
    vi.stubGlobal('fetch', (u: string) => (u.includes('loops.') ? Promise.resolve(new Response('', { status: 404 })) : real(u)));
    const { ctx, go, events } = await play();
    go(1, [0, 1, 0], { berserk: true });
    events.emit('chargeRelease', { ownerId: ME, pos: v3(), radius: 3, charge: 1 });
    expect(ctx.sources).toHaveLength(1);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('in a fight the places step back, once, and come back 4 s after the last of it; what is his does not', async () => {
    const { ctx, node, go, events } = await play();
    go(1, [0, 1, 0], { berserk: true });
    const world = node('river').to!.to!, master = node('berserk-on').to!.to!;
    expect(world.to).toBe(master);
    expect(world).not.toBe(master);
    const said = () => world.gain.calls.filter((c) => c.how === 'target').map((c) => +c.to.toFixed(2));
    events.emit('chargeRelease', { ownerId: ME, pos: v3(), radius: 3, charge: 1 }); // (his sword in the air is no fight)
    expect(said()).toEqual([]);
    const warn = () => events.emit('enemyTelegraph', { enemyId: 900, pos: v3(0, 0, 9), kind: 'slash', duration: 0.4 });
    warn();
    expect(said()).toEqual([0.45]);
    go(3, [0, 1, 0]);
    warn();
    go(3.9, [0, 1, 0]);
    expect(said()).toEqual([0.45]);
    go(0.3, [0, 1, 0]);
    expect(said()).toEqual([0.45, 1]);
    expect(ctx.state).toBe('running');
  });

  it('ten seconds of dodging silent warnings without a hit keep the places down until 4 s after the last warning', async () => {
    fakeBrowser((n, v) => vi.stubGlobal(n, v), SOUND_NAMES); // real made list: warn-light / warn-heavy have no files
    const { node, go, events } = await play();
    go(1, [0, 1, 0]);
    const world = node('river').to!.to!;
    const said = () => world.gain.calls.filter((c) => c.how === 'target').map((c) => +c.to.toFixed(2));
    const warn = () => events.emit('enemyTelegraph', { enemyId: 901, pos: v3(0, 0, 9), kind: 'slash', duration: 0.4 });
    warn();
    expect(said()).toEqual([0.45]);
    for (let s = 0; s < 5; s++) {
      go(2, [0, 1, 0]);
      warn();
    }
    expect(said()).toEqual([0.45]); // 10 s of dodging with zero hits: stayed down the whole time
    go(3.9, [0, 1, 0]);
    expect(said()).toEqual([0.45]);
    go(0.3, [0, 1, 0]);
    expect(said()).toEqual([0.45, 1]);
  });

  it('one looping voice, begun when needed, up in 0.1 s and down in 0.25', async () => {
    const { audio, node, go, loops, begun } = await play();
    go(1, FAR_OFF);
    expect(loops('berserk-on')).toHaveLength(0);
    go(3, FAR_OFF, { berserk: true });
    expect(loops('berserk-on')).toHaveLength(1);
    expect(loops('berserk-on')[0].loop).toBe(true);
    expect(begun('berserk-on')).toBe(1);
    expect(audio.heard.find((h) => h.name === 'berserk-on')!.silent).toBe(false);
    expect(audio.lasting['berserk-on']).toBe(1);
    go(0.5, FAR_OFF);
    const calls = node('berserk-on').gain.calls;
    expect(calls.map((c) => [c.how, c.to])).toEqual([['target', 1], ['target', 0]]);
    expect(calls[0].glide * 3).toBeCloseTo(0.1);
    expect(calls[1].glide * 3).toBeCloseTo(0.25);
  });

  it('the held breath: a bigger fire for each charge, nothing that strikes as one more is loaded, and gone at once as he lets go or is hit', async () => {
    const { audio, go } = await play();
    const hold = (level: 1 | 2 | 3, progress = 1) => ({ fireCharge: { level, progress, holding: true } }) as Partial<CharacterView>;
    const now = () => (['breath-charge', 'breath-charge-2', 'breath-charge-3'] as const).map((n) => Math.round(audio.lasting[n] * 10) / 10);
    await vi.waitFor(() => { go(0.3, FAR_OFF, hold(1)); expect(now()).toEqual([1, 0, 0]); });
    go(0.7, FAR_OFF, hold(2));
    expect(now()).toEqual([0, 1, 0]);
    go(0.7, FAR_OFF, hold(3));
    expect(now()).toEqual([0, 0, 1]);
    expect(audio.heard.map((h) => h.name).filter((n) => n.startsWith('breath') && !n.startsWith('breath-charge'))).toEqual([]);
    go(0.3, FAR_OFF);
    expect(now()).toEqual([0, 0, 0]);
    const of = (n: 'breath-charge' | 'breath-charge-2' | 'breath-charge-3') => SOUNDS[n].level;
    expect([of('breath-charge-2') - of('breath-charge'), of('breath-charge-3') - of('breath-charge-2')].every((d) => d >= 3)).toBe(true);
    for (const w of ['ronin-draw', 'bow-draw', 'cast-charge', 'cast-light', 'warn-light', 'warn-heavy'] as const) expect(SOUNDS[w].level - of('breath-charge-3'), w).toBeGreaterThanOrEqual(6);
  });

  it('the breath he lets go steps back while a warning sounds', async () => {
    const { e, ctx } = await engine(3);
    const loud = (warned: boolean): number => {
      let sum = 0;
      for (let i = 0; i < 60; i++) {
        ctx.currentTime += 5;
        if (warned) e.play(cue('ronin-draw', 501));
        e.play(cue('breath-out', ME, { own: true }));
        sum += 20 * Math.log10(ctx.sources.at(-1)!.to!.gain.value);
      }
      return sum / 60;
    };
    const free = loud(false), warned = loud(true);
    expect(free - warned).toBeGreaterThan(5);
    expect(free - warned).toBeLessThan(7);
  });

  it('stopped after two silent seconds, not before; needed again, begun again', async () => {
    const { go, loops, ctx, begun } = await play();
    go(1, FAR_OFF, { phased: true });
    const first = loops('phase-on')[0];
    go(1.8, FAR_OFF);
    expect(first.stopped).toBe(false);
    go(0.2, FAR_OFF, { phased: true });
    expect(loops('phase-on')).toEqual([first]);
    go(3.5, FAR_OFF);
    expect(first.stopped).toBe(true);
    expect(loops('phase-on')).toHaveLength(0);
    const before = ctx.sources.length;
    go(0.5, FAR_OFF, { phased: true });
    expect(ctx.sources).toHaveLength(before + 1);
    expect(begun('phase-on')).toBe(2);
  });

  it('it is outside the voices, and silent with the master', async () => {
    const { ctx, node, go } = await play();
    go(1, [0, 1, 0]);
    expect(node('campfire').to!.to!.to, 'by way of the places’ own gain').toBe(ctx.nodes[1]);
    expect(node('berserk-on').to!.to).toBe(ctx.nodes[1]);
  });

  it('while paused nothing is sent', async () => {
    const { node, go } = await play();
    go(1, [0, 1, 0]);
    const n = node('campfire').gain.calls.length;
    go(1, FAR_OFF, {}, true);
    expect(node('campfire').gain.calls).toHaveLength(n);
    go(0.2, FAR_OFF);
    expect(node('campfire').gain.calls.length).toBeGreaterThan(n);
  });

  it('the other version is taken up at once', async () => {
    const { audio, go, loops } = await play();
    go(1, [0, 1, 0]);
    const a = loops('river')[0];
    audio.settings.choose('river', 'b');
    go(0.2, [0, 1, 0]);
    expect(a.stopped).toBe(true);
    expect(loops('river')).toHaveLength(1);
    expect(loops('river')[0].buffer).not.toBe(a.buffer);
  });

  it('nothing jumps, even when he does: no frame changes it by more than its glide allows', async () => {
    const { audio, go } = await play();
    const last = { ...audio.lasting };
    let most = 0;
    for (let i = 0; i < 600; i++) {
      // from the fire to nowhere and back, once a second
      go(DT, i % 60 < 30 ? [0, 1, 0] : FAR_OFF, { berserk: i % 40 < 20 });
      for (const n of LASTING) {
        const change = Math.abs(audio.lasting[n] - last[n]);
        expect(change, n).toBeLessThanOrEqual(1 - Math.exp(-DT / Math.min(...GLIDE[n])) + 0.001);
        if (n === 'river') most = Math.max(most, change);
        last[n] = audio.lasting[n];
      }
    }
    expect(most).toBeGreaterThan(0.01);
  });

  it('10,000 frames make no node, and at most ten calls a second for each loudness and each side', async () => {
    const { ctx, node, go, loops } = await play();
    go(5, [0, 1, 0]);
    for (const n of ['river', 'waterfall-near', 'waterfall-far', 'campfire'] as const) expect(loops(n), n).toHaveLength(1);
    const nodes = ctx.nodes.length;
    const calls = () => LASTING.map((n) => [node(n).gain.calls.length, node(n).to!.pan.calls.length]).flat();
    const before = calls();
    const start = ctx.currentTime;
    for (let i = 0; i < 10_000; i++) go(DT, [4 * Math.sin(i / 50), 1, 0]);
    expect(ctx.nodes).toHaveLength(nodes);
    const after = calls();
    const most = 10 * (ctx.currentTime - start) + 1;
    after.forEach((n, i) => expect(n - before[i], `${LASTING[i >> 1]} ${i % 2 ? 'side' : 'loudness'}`).toBeLessThanOrEqual(most));
    expect(after[2 * LASTING.indexOf('campfire')] - before[2 * LASTING.indexOf('campfire')]).toBeGreaterThan(100);
  });

  it('standing still sends nothing at all', async () => {
    const { node, go } = await play();
    go(5, [0, 1, 0]);
    const calls = () => LASTING.reduce((s, n) => s + node(n).gain.calls.length + node(n).to!.pan.calls.length, 0);
    const before = calls();
    go(20, [0, 1, 0]);
    expect(calls()).toBe(before);
  });

  it('a level it cannot read costs these sounds only', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const lv = { ...level(), rivers: undefined as never };
    const events = new EventBus<GameEvents>();
    const audio = createAudio({ events, level: lv, physics: new PhysicsWorld({ ...lv, rivers: [] }), playerId: () => ME });
    done.push(() => audio.dispose(), () => warn.mockRestore());
    audio.load();
    window.dispatchEvent(new Event('click'));
    await vi.waitFor(() => expect(audio.ready).toBe(true));
    for (let i = 0; i < 60; i++) {
      FakeContext.all[0].currentTime += DT;
      expect(() => audio.frame(camera(), false)).not.toThrow();
    }
    expect(warn).toHaveBeenCalledTimes(1);
    events.emit('jump', { id: ME, pos: v3(), kind: 'ground' });
    expect(audio.heard.at(-1)).toMatchObject({ name: 'jump', silent: false });
    expect(SOUNDS.jump.made).toBe(true);
  });
});

describe('choices', () => {
  const store = new Map<string, string>();
  const KEY = 'river-ninja-sound';
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
  });

  it('hold at once and in the next visit; a sound that is like another one follows it and has none of its own', () => {
    const s = createSettings();
    let told = 0;
    s.onChange(() => told++);
    s.choose('hit-body', 'b');
    s.choose('hit-body', 'c'); // it has two
    s.choose('hit-body-heavy', 'a');
    expect(told).toBe(1);
    for (const now of [s, createSettings()]) expect([now.pick('hit-body'), now.pick('hit-body-heavy'), now.pick('step-earth')]).toEqual(['b', 'b', 'a']);
    s.choose('hit-body', 'a');
    expect(createSettings().pick('hit-body-heavy')).toBe('a');
  });

  it('between sounds that have been replaced since are dropped; the volume is kept', () => {
    for (const old of ['{"volume":0.3,"b":["hit-body"]}', '{"volume":0.3,"picked":{"hit-body":"b"}}', '{"volume":0.3,"set":4,"picked":{"hit-body":"b"}}']) {
      store.set(KEY, old);
      const s = createSettings();
      expect([s.volume, s.pick('hit-body')], old).toEqual([0.3, 'a']);
    }
    store.set(KEY, '{"set":5,"picked":{"hit-body":"b","nonsense":"b","step-earth":"f"}}');
    expect([createSettings().pick('hit-body'), createSettings().pick('step-earth')]).toEqual(['b', 'a']);
  });
});
