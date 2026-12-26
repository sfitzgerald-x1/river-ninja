import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { CharacterView, GameEvents, Level, LevelPath, Solid } from '../core/contract';
import { EventBus } from '../core/events';
import { Rng, box3, v3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { terrainFromFn } from '../core/terrain';
import { makeTestLevel } from '../core/testLevel';
import { Engine } from './engine';
import { FakeContext, camera, fakeBrowser } from './fakeAudio.testkit';
import { createAudio } from './index';
import { Places } from './lasting';
import type { Cue } from './listen';
import { BACKGROUND, CALLS, Calls, FILES, STRETCHES, Seasons, farLeft, windLeft } from './seasons';
import { createSettings } from './settings';
import { SOUNDS, SOUND_NAMES, dB, type SoundName } from './sounds';

const ME = 1;
const DT = 1 / 60;
/** Four legs of 240 m, 40 m between them: the borders are at 260, 540 and 820. */
const legs = (): LevelPath[] => [1, 2, 3, 4].map((leg) => ({ id: `leg-${leg}`, leg, surface: 'earth', width: 3, points: [v3(0, 0, 280 * leg - 160), v3(0, 0, 280 * leg - 280), v3(0, 0, 280 * leg - 40)] }) as LevelPath);
const BORDERS = [260, 540, 820];
/** The middle of each season, and which stretch that is where summer has no village. */
const MIDDLE = [100, 400, 680, 960];
const ON = [0, 1, 3, 4];
/** With this wall the village begins at 440 m; it is alone from there to 510. */
const WALL: Solid = { id: 2, box: box3(30, 0, 440, 60, 12, 441), material: 'stone', tag: 'town-wall' };
/** Over spring's road at 140 m. */
const ROOF: Solid = { id: 1, box: box3(-5, 4, 135, 5, 5, 145), material: 'wood' };
const level = (more: Partial<Level> = {}): Level => ({ ...makeTestLevel(), solids: [ROOF], zones: [], rivers: [], falls: [], decor: [], paths: legs(), terrain: terrainFromFn(-160, -160, 8, 41, 181, () => 0), ...more });
const power = (w: readonly number[]): number => w.reduce((s, v) => s + v * v, 0);

const only = (n: number): number[] => STRETCHES.map((_, i) => (i === n ? 1 : 0));

describe('where the seasons lie', () => {
  it('a border is halfway between the end of one leg and the beginning of the next, whatever has no leg', () => {
    expect(new Seasons([...legs(), { id: 'none', surface: 'earth', width: 3, points: [v3(0, 0, -900), v3(0, 0, 900)] }]).borders).toEqual(BORDERS);
  });

  it('the squares of the shares add up to 1 everywhere, also where two borders lie close together', () => {
    const close = legs().map((p) => ({ ...p, points: p.points.map((q) => v3(0, 0, q.z / 14)) }));
    for (const paths of [legs(), close]) {
      const s = new Seasons(paths);
      for (let z = -200; z < 1200; z += 0.7) {
        const w = s.weights(0, z);
        expect(power(w), `${z}`).toBeCloseTo(1, 9);
        for (const v of w) expect(v, `${z}`).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('one season alone from 30 m to each side of a border on, both as loud right at it, and no step between', () => {
    const s = new Seasons(legs());
    MIDDLE.forEach((z, n) => expect([...s.weights(5, z)], STRETCHES[ON[n]]).toEqual(only(ON[n])));
    BORDERS.forEach((b, n) => {
      for (const [d, one] of [[-60, ON[n]], [-30, ON[n]], [30, ON[n + 1]], [60, ON[n + 1]]]) expect(s.weights(0, b + d)[one], `${d} m`).toBeCloseTo(1, 9);
      expect(s.weights(0, b)[ON[n]]).toBeCloseTo(Math.SQRT1_2);
      expect(s.weights(0, b)[ON[n + 1]]).toBeCloseTo(Math.SQRT1_2);
    });
    let last = [...s.weights(0, -200)];
    for (let z = -199; z < 1200; z++) {
      const w = [...s.weights(0, z)];
      w.forEach((v, i) => expect(Math.abs(v - last[i]), `${z}`).toBeLessThan(0.03));
      last = w;
    }
  });

  it('a level without paths of all four legs has none', () => {
    for (const paths of [undefined, [], legs().slice(1), legs().map(({ leg: _, ...p }) => p)]) {
      const s = new Seasons(paths);
      expect([...s.weights(0, 400)]).toEqual([0, 0, 0, 0, 0]);
      expect(FILES.some((_, n) => s.near(n, 0, 400))).toBe(false);
    }
  });

  it('the game’s own answer goes first, and beside the garden the legs do; with one, all four are near', () => {
    const own = [0, 0.6, 0.8, 0], s = new Seasons(legs(), (x) => (x > 50 ? own : null));
    expect([...s.weights(60, 960)], 'its summer is as the village').toEqual([0, 0, 0.6, 0.8, 0]);
    expect([...s.weights(40, 960)]).toEqual([0, 0, 0, 0, 1]);
    expect(FILES.map((_, n) => s.near(n, 60, 960))).toEqual([true, true, true]);
    expect(FILES.map((_, n) => s.near(n, 40, 960))).toEqual([false, false, false]);
  });

  it('the village is what lies within its walls and past the last of them: along their outside it is forest still, and a parapet or a wall of another season is none', () => {
    const wall = (x0: number, z0: number, x1: number, z1: number, high = 12): Solid => ({ ...WALL, box: box3(x0, 0, z0, x1, high, z1) });
    // its near side at 400 m, its side at 0 m, and the far one at 500 m; the road runs along at x = -20 and goes in at 460 m
    const s = new Seasons(legs(), undefined, [ROOF, wall(0, 400, 80, 401), wall(0, 400, 1, 500), wall(-90, 500, 80, 501), wall(-15, 458, 0, 462, 2), wall(0, 100, 9, 101), wall(-99, 700, 9, 701)]);
    expect(s.borders).toEqual(BORDERS);
    for (const [x, z] of [[-20, 300], [40, 380], [-20, 400], [-20, 460], [-15, 480]]) expect([...s.weights(x, z)], `${x}, ${z}`).toEqual(only(1));
    for (const [x, z] of [[1, 402], [40, 405], [2, 460], [40, 490], [-60, 505]]) expect([...s.weights(x, z)], `${x}, ${z}`).toEqual(only(2));
    expect(s.weights(-7, 460)[1]).toBeCloseTo(Math.SQRT1_2);
    expect(s.weights(-7, 460)[2]).toBeCloseTo(Math.SQRT1_2);
    for (let z = -200; z < 1200; z += 0.7) for (const x of [-20, -5, 30]) expect(power(s.weights(x, z)), `${x}, ${z}`).toBeCloseTo(1, 9);
  });
});

const TREE = v3(14, 2, 25);
const wood = (there: boolean) => ({ crown: () => (there ? TREE : null) });
/** `seconds` of calls round (10, 3, 20): when each came, and what it was. */
function calls(seed: number, seconds: number, shares: readonly number[], o: { fight?: boolean; roof?: boolean; tree?: boolean } = {}): (Cue & { at: number })[] {
  const c = new Calls(seed), list: (Cue & { at: number })[] = [];
  for (let i = 0; i < seconds / DT; i++) {
    const cue = c.step(DT, 10, 3, 20, shares, o.roof ?? false, o.fight ?? false, wood(o.tree ?? false));
    if (cue) list.push({ ...cue, at: i * DT });
  }
  return list;
}
const gaps = (list: { at: number }[]): number[] => list.slice(1).map((c, i) => c.at - list[i].at);

describe('the calls', () => {
  it('ten minutes of a season without any: none', () => {
    expect(calls(1, 600, only(4), { tree: true })).toEqual([]);
  });

  it('autumn: single calls in the quiet, never two at a time, never one twice running nor from the same side, and no leaves', () => {
    const list = calls(1, 7200, only(3), { tree: true }), AUTUMN = CALLS.filter((c) => c.stretch === 3), LONGEST = 3.7; // s: the geese
    expect(new Set(list.map((c) => c.name))).toEqual(new Set(['call-autumn', 'call-cricket', 'call-owl', 'call-jay', 'call-geese']));
    for (const { name, gap } of AUTUMN) {
      const g = gaps(list.filter((c) => c.name === name));
      expect(Math.min(...g), name).toBeGreaterThanOrEqual(gap[0] - 2 * DT);
      expect(g.reduce((s, v) => s + v, 0) / g.length, `${name}, on average`).toBeLessThan((gap[0] + gap[1]) / 2 + 8);
    }
    list.slice(1).forEach((c, i) => {
      const last = list[i], lasts = last.name === 'call-geese' ? LONGEST : 2.1;
      expect(c.at - last.at, `${last.name}, ${c.name}`).toBeGreaterThan(lasts + 1.5);
      if (c.name === last.name) expect(SOUNDS[c.name].kin, `${c.name} twice`).toBe(2); // (another bird, by the engine)
      const [a, b] = [last, c].map((q) => ({ x: q.x - 10, z: q.z - 20 }));
      expect((a.x * b.x + a.z * b.z) / Math.hypot(a.x, a.z) / Math.hypot(b.x, b.z), 'cosine between the two').toBeLessThan(0.501);
    });
  });

  it('the geese pass over him to the other side, and nothing else moves', () => {
    for (const c of calls(1, 3600, only(3))) {
      if (c.name !== 'call-geese') expect(c.to, c.name).toBeUndefined();
      else expect([c.to!.x - 10, c.to!.z - 20]).toEqual([expect.closeTo(10 - c.x), expect.closeTo(20 - c.z)]);
    }
  });

  it('in summer’s forest a bird now and then, in the village one every 6 to 12 s', () => {
    for (const [n, a, b] of [[1, 20, 30], [2, 6, 12]]) {
      const list = calls(1, 1800, only(n));
      expect(new Set(list.map((c) => c.name)), STRETCHES[n]).toEqual(new Set(['call-summer']));
      for (const v of gaps(list)) expect([v > a - 2 * DT, v < b + 2 * DT], `${STRETCHES[n]} ${v}`).toEqual([true, true]);
    }
  });

  it('leaves stir only in the village and only in a tree that stands near him, and from there', () => {
    const leaves = (n: number, tree: boolean) => calls(1, 600, only(n), { tree }).filter((c) => c.name === 'call-leaves');
    expect([leaves(2, false), leaves(1, true)]).toEqual([[], []]);
    const list = leaves(2, true);
    expect(list.length).toBeGreaterThan(50);
    for (const c of list) expect([c.x, c.z, c.y >= TREE.y + 2, c.y <= TREE.y + 5]).toEqual([TREE.x, TREE.z, true, true]);
  });

  it('spring: 0.7 to 2.4 s, and one in three is answered from the other side', () => {
    const list = calls(1, 600, only(0)).filter((c) => c.name === 'call-spring'), g = gaps(list);
    for (const v of g) expect([v > 0.35 - DT, v < 2.4 + 2 * DT], `${v}`).toEqual([true, true]);
    const answers = g.flatMap((v, i) => (v < 0.7 - 2 * DT ? [i] : [])); // (those that are surely one: seven in nine)
    expect(answers.length / list.length).toBeGreaterThan(0.1);
    expect(answers.length / list.length).toBeLessThan(0.3);
    for (const i of answers) {
      const [a, b] = [list[i], list[i + 1]].map((c) => ({ x: c.x - 10, z: c.z - 20 }));
      expect((a.x * b.x + a.z * b.z) / Math.hypot(a.x, a.z) / Math.hypot(b.x, b.z), 'cosine between the two').toBeLessThan(-0.85);
    }
    expect(list.length, 'about one in 1.3 s').toBeGreaterThan(350);
  });

  it('the cuckoo calls in spring alone, at most once a minute, and always from afar', () => {
    const list = calls(2, 3600, only(0)).filter((c) => c.name === 'call-cuckoo');
    expect(list.length).toBeGreaterThan(15);
    for (const v of gaps(list)) expect(v).toBeGreaterThanOrEqual(60 - DT);
    for (const c of list) expect(Math.hypot(c.x - 10, c.z - 20)).toBeGreaterThanOrEqual(25);
  });

  it('come from their distance and height, and from both sides about equally often', () => {
    for (const n of [0]) {
      const list = calls(3, 3600, only(n));
      for (const c of list) {
        const { far, up } = CALLS.find((k) => k.name === c.name)!, d = Math.hypot(c.x - 10, c.z - 20), h = c.y - 3;
        expect([d >= far![0] - 1e-9, d <= far![1] + 1e-9, h >= up[0] - 1e-9, h <= up[1] + 1e-9], `${c.name} ${d} ${h}`).toEqual([true, true, true, true]);
      }
      for (const right of [list.filter((c) => c.x > 10), list.filter((c) => c.z > 20)]) {
        expect(right.length / list.length, STRETCHES[n]).toBeGreaterThan(0.42);
        expect(right.length / list.length, STRETCHES[n]).toBeLessThan(0.58);
      }
    }
  });

  it('none under a roof, none where the share is a half or less, but at its border', () => {
    expect(calls(1, 120, only(0), { roof: true })).toEqual([]);
    expect(calls(1, 120, [0.5, 0.5, 0.5, 0.5, 0])).toEqual([]);
    expect(calls(1, 59, [Math.SQRT1_2, Math.SQRT1_2, 0, 0, 0]).length).toBeGreaterThan(20);
  });

  it('in a fight half as often and 6 dB softer', () => {
    for (const n of [0]) {
      const calm = calls(5, 3000, only(n)), fight = calls(5, 3000, only(n), { fight: true });
      expect(fight.length / calm.length, STRETCHES[n]).toBeGreaterThan(0.44);
      expect(fight.length / calm.length, STRETCHES[n]).toBeLessThan(0.56);
      for (const c of calm) expect(c.gain).toBe(1);
      for (const c of fight) expect(c.gain).toBeCloseTo(dB(-6));
    }
  });

  it('a pause is no time: none is due because of it', () => {
    const c = new Calls(1);
    expect(c.step(600, 0, 0, 0, only(0), false, false, wood(false)), 'the frame after it').toBeNull();
    for (let i = 0; i < 5; i++) expect(c.step(DT, 0, 0, 0, only(0), false, false, wood(false))).toBeNull();
  });

  it('the same seed gives the same calls, another seed others', () => {
    const told = (seed: number): string => JSON.stringify(calls(seed, 120, only(0)));
    expect(told(4)).toBe(told(4));
    expect(told(4)).not.toBe(told(5));
  });
});

let done: (() => void)[] = [];
let warn: MockInstance<typeof console.warn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  for (const fn of done) fn();
  done = [];
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const soon = () => new Promise((r) => setTimeout(r, 0));

/** The whole sound on the road. `gate`: what a file waits for, or a status in place of the file. */
async function travel(o: { level?: Level; seed?: number; season?: (x: number, z: number) => readonly number[] | null; gate?: (file: string) => Promise<void> | number | undefined } = {}) {
  fakeBrowser((n, v) => vi.stubGlobal(n, v), SOUND_NAMES, 2.5, 5);
  const real = globalThis.fetch as unknown as (u: string) => Promise<Response>, asked: string[] = [];
  vi.stubGlobal('fetch', async (u: string) => {
    const file = u.split('/').pop()!;
    asked.push(file);
    const g = o.gate?.(file);
    if (typeof g === 'number') return new Response('', { status: g });
    await g;
    return real(u);
  });
  const lv = o.level ?? level(), events = new EventBus<GameEvents>();
  const audio = createAudio({ events, level: lv, physics: new PhysicsWorld(lv), playerId: () => ME, seed: o.seed ?? 1, season: o.season });
  done.push(() => audio.dispose());
  audio.load();
  window.dispatchEvent(new Event('click'));
  await vi.waitFor(() => expect(audio.ready).toBe(true));
  await vi.waitFor(() => expect(asked).toContain('loops.bin'));
  await soon();
  const ctx = FakeContext.all[0];
  const told: { name: SoundName; at: number }[] = [];
  /** He stands at z for so long; what begins meanwhile is written down. */
  const go = async (seconds: number, z: number, more: { paused?: boolean; x?: number } = {}): Promise<SoundName[]> => {
    const from = told.length;
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      ctx.currentTime += DT;
      const last = audio.heard.at(-1), n = ctx.sources.length;
      audio.frame(camera(more.x ?? 0, 2, z - 5), more.paused ?? false, { pos: v3(more.x ?? 0, 0, z) } as CharacterView);
      if (ctx.sources.length > n && audio.heard.at(-1) !== last) told.push({ name: audio.heard.at(-1)!.name, at: ctx.currentTime });
      if (i % 60 === 0) await soon(); // (files come between two frames)
    }
    await soon();
    return told.slice(from).map((t) => t.name);
  };
  const bed = () => +audio.lasting['season-spring'].toFixed(2);
  const warnHim = () => events.emit('enemyTelegraph', { enemyId: 900, pos: v3(0, 0, 109), kind: 'slash', duration: 0.4 });
  return { audio, ctx, asked, told, go, bed, warnHim };
}
const isCall = (n: SoundName): boolean => n.startsWith('call-');
const seasonFiles = (asked: string[]): string[] => asked.filter((f) => /^(spring|summer|autumn|winter)/.test(f));

describe('on the road', () => {
  it('a season is fetched from 120 m before its border, and once; one without a sound never', async () => {
    const { asked, go } = await travel();
    expect(asked, 'the first files first').toEqual(['first.json', 'first.bin', 'loops.json', 'loops.bin']);
    const next = async (z: number): Promise<string[]> => { const n = asked.length; await go(0.3, z); return asked.slice(n); };
    for (const z of [960, 941]) expect(await next(z), `${z}`).toEqual([]);
    expect(await next(939)).toEqual(['autumn.json', 'autumn.bin']);
    expect(await next(661)).toEqual([]);
    expect(await next(659)).toEqual(['summer.json', 'summer.bin']);
    expect(await next(381)).toEqual([]);
    expect(await next(379)).toEqual(['spring.json', 'spring.bin']);
    for (const z of [...MIDDLE, 379]) expect(await next(z), `${z}`).toEqual([]);
    expect(FILES).toEqual(['spring', 'summer', 'autumn']);
    expect(warn).not.toHaveBeenCalled();
  });

  it('no season is asked for before the first files are decoded', async () => {
    let come = (): void => undefined;
    const later = new Promise<void>((r) => (come = r));
    fakeBrowser((n, v) => vi.stubGlobal(n, v), SOUND_NAMES, 2.5);
    const real = globalThis.fetch as unknown as (u: string) => Promise<Response>, asked: string[] = [];
    vi.stubGlobal('fetch', async (u: string) => { asked.push(u.split('/').pop()!); if (u.includes('first.')) await later; return real(u); });
    const lv = level(), audio = createAudio({ events: new EventBus<GameEvents>(), level: lv, physics: new PhysicsWorld(lv), playerId: () => ME });
    done.push(() => audio.dispose());
    audio.load();
    window.dispatchEvent(new Event('click'));
    const frame = () => { FakeContext.all[0].currentTime += 0.2; audio.frame(camera(0, 2, 100), false); };
    for (let i = 0; i < 20; i++) { frame(); await soon(); }
    expect(asked).toEqual(['first.json', 'first.bin']);
    come();
    await vi.waitFor(() => { frame(); expect(asked).toContain('spring.bin'); });
  });

  it('spring and summer have their bed and their birds, autumn single calls and no bed, winter nothing, and spring fades out over the border', async () => {
    const { audio, go, bed } = await travel();
    for (const [n, z] of MIDDLE.entries()) {
      const heard = await go(45, z);
      expect([bed(), audio.lasting['season-summer']], STRETCHES[ON[n]]).toEqual([n === 0 ? 1 : 0, n === 1 ? 1 : 0]);
      const told = [...new Set(heard.filter(isCall))];
      if (n === 2) expect([told.includes('call-autumn'), told.includes('call-cricket'), told.includes('call-leaves')]).toEqual([true, true, false]);
      else expect(told, STRETCHES[ON[n]]).toEqual([['call-spring'], ['call-summer'], [], []][n]);
    }
    await go(10, BORDERS[0]);
    expect(bed()).toBe(0.71);
  });

  it('the village hears the forest’s cicadas 14.5 dB softer, in one round that goes on, and no step on the way', async () => {
    const { audio, ctx, go } = await travel({ level: level({ solids: [WALL] }) });
    const loud = () => audio.lasting['season-summer'];
    await go(10, 400);
    expect(loud()).toBeCloseTo(1);
    const rounds = ctx.sources.filter((s) => s.buffer && s.loop).length;
    await go(10, 490);
    expect(loud()).toBeCloseTo(dB(-14.5), 2);
    expect(ctx.sources.filter((s) => s.buffer && s.loop)).toHaveLength(rounds);
    const lv = level({ solids: [WALL] }), p = new Places(lv, new PhysicsWorld(lv));
    let last = 1;
    for (let z = 400; z < 500; z++) {
      p.ask(camera(0, 2, z), z);
      expect(Math.abs(p.loud['season-summer'] - last), `${z}`).toBeLessThan(0.12);
      last = p.loud['season-summer'];
    }
  });

  it('a tree near him is one within 10 m with leaves or needles, no shrub and no cane, and none behind a wall', () => {
    const at = (kind: string, x: number, tag?: string) => ({ kind, pos: v3(x, 1, 490), tag });
    const crown = (decor: unknown[], solids: Solid[] = []) => { const lv = level({ decor: decor as Level['decor'], solids }), p = new Places(lv, new PhysicsWorld(lv)); p.ask(camera(0, 2, 490), 0); return p.crown(0, 0, 490, new Rng(1)); };
    expect(crown([at('maple', 9)])).toEqual(v3(9, 1, 490));
    expect(crown([at('maple', 11), at('bamboo', 3), at('maple', 3, 'maple-shrub')])).toBeNull();
    expect(crown([])).toBeNull();
    const trunk: Solid = { id: 3, box: box3(8.5, 0, 489.5, 9.5, 8, 490.5), material: 'wood' }, wall: Solid = { id: 4, box: box3(5, 0, 480, 6, 6, 500), material: 'stone' };
    expect(crown([at('maple', 9)], [trunk]), 'its own trunk hides it not').toEqual(v3(9, 1, 490));
    expect(crown([at('maple', 9)], [trunk, wall]), 'the town’s wall does').toBeNull();
  });

  it('the wind is whole in spring and gone in all the others, in canes, in leaves and over snow; and no step at a border', () => {
    const WINDS = ['wind-bamboo', 'wind-leaves', 'wind-snow'] as const;
    const at = (z: number, paths: LevelPath[] | undefined, more: Partial<Level> = {}): number[] => {
      const lv = level({ paths, solids: [], ...more }), p = new Places(lv, new PhysicsWorld(lv));
      for (let i = 0; i < 8; i++) p.ask(camera(0, 2, z), i);
      return WINDS.map((w) => p.loud[w]);
    };
    const woods = { decor: [100, 400, 680, 960].flatMap((z) => (['bamboo', 'maple'] as const).map((kind) => ({ kind, pos: v3(6, 0, z) }))) as Level['decor'] };
    const snow = { backdrop: { ...makeTestLevel().backdrop, snow: { line: -3, full: 1 } } };
    for (const more of [woods, { ...woods, ...snow }]) {
      const whole = at(100, undefined, more);
      expect(whole.filter((v) => v > 0).length).toBeGreaterThanOrEqual(2);
      MIDDLE.forEach((z, n) => at(z, legs(), more).forEach((v, i) => expect(v, `${WINDS[i]} in ${STRETCHES[ON[n]]}`).toBeCloseTo(whole[i] * [1, 0, 0, 0][n], 9)));
    }
    const s = new Seasons(legs());
    let last = 1;
    for (let z = 0; z < 1100; z++) {
      const w = windLeft(s.weights(0, z));
      expect(Math.abs(w - last), `${z}`).toBeLessThan(0.03);
      last = w;
    }
    expect(last).toBe(0);
    expect([windLeft([0, 0, 0, 0, 0]), farLeft([0, 0, 0, 0, 0])], 'a level without seasons').toEqual([1, 1]);
    expect(BACKGROUND.winter).toEqual({ calls: [], wind: 0, within: 35 });
  });

  it('in the garden, which lies above the snow line, snow is heard only as far as its winter goes', () => {
    const lv = level({ solids: [], backdrop: { ...makeTestLevel().backdrop, snow: { line: -3, full: 1 } } });
    const wind = (season?: readonly number[]): number => { const p = new Places(lv, new PhysicsWorld(lv), new Seasons(legs(), season && (() => season))); for (let i = 0; i < 8; i++) p.ask(camera(0, 2, 100), i); return p.loud['wind-snow']; };
    expect(wind()).toBeGreaterThan(0.1);
    for (const only of [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]) expect(wind(only), `${only}`).toBe(0);
    expect(wind([Math.SQRT1_2, 0, 0, Math.SQRT1_2]), 'at the border of the two').toBeGreaterThan(0);
  });

  it('in winter nothing that lasts is heard from beyond 35 m, from there a waterfall fades in; elsewhere it is heard as ever', () => {
    MIDDLE.forEach((z, n) => {
      const falls = [{ lip: v3(150, 12, z), foot: v3(150, 0, z), drop: 12, halfWidth: 4 }] as unknown as Level['falls'];
      const at = (d: number, paths: LevelPath[] | undefined): number[] => { const lv = level({ paths, solids: [], falls }), p = new Places(lv, new PhysicsWorld(lv)); p.ask(camera(150 - d, 2, z), 0); return [p.loud['waterfall-far'], p.loud['waterfall-near']]; };
      for (const d of [10, 20, 30, 34, 36, 41, 60, 100]) {
        const [far, near] = at(d, legs()), whole = at(d, undefined);
        if (n < 3) expect([far, near], `${STRETCHES[ON[n]]}, ${d} m`).toEqual(whole);
        else {
          expect(far, `${d} m`).toBe(0);
          if (d > 35) expect(near, `${d} m`).toBe(0);
          else expect(near, `${d} m`).toBeGreaterThan(0);
          if (d === 34) expect(near, 'softly at first').toBeLessThan(0.1);
          if (d < 18) expect(near).toBe(whole[1]);
        }
      }
      expect(at(60, undefined)[0]).toBeGreaterThan(0.2);
    });
    const lasting = ['stream', 'river', 'campfire'] as const;
    for (const s of lasting) expect(SOUNDS[s].reach, `${s}: carries no farther anywhere`).toBeLessThanOrEqual(BACKGROUND.winter.within!);
  });

  it('a level without legs: silence, and no fetch', async () => {
    const { asked, go, bed, ctx } = await travel({ level: level({ paths: undefined }) });
    const heard = await go(20, 100);
    expect(seasonFiles(asked)).toEqual([]);
    expect(bed()).toBe(0);
    expect(heard.filter(isCall)).toEqual([]);
    expect(ctx.sources.filter((s) => s.buffer && s.loop), 'but the wind').toHaveLength(1);
  });

  it('in the garden the game’s shares are heard: spring beside winter, and silence next to it', async () => {
    const { go, bed, asked } = await travel({ season: (x) => (x > 50 ? [0.8, 0, 0, 0.6] : null) });
    await go(12, 960);
    expect([bed(), seasonFiles(asked)]).toEqual([0, []]);
    await go(1, 960, { x: 60 });
    expect(seasonFiles(asked).sort()).toEqual(['autumn.bin', 'autumn.json', 'spring.bin', 'spring.json', 'summer.bin', 'summer.json']);
    const heard = await go(25, 960, { x: 60 });
    expect(bed()).toBe(0.8);
    expect(new Set(heard.filter(isCall))).toEqual(new Set(['call-spring']));
    await go(12, 960);
    expect(bed()).toBe(0);
  });

  it('a bed is silent until its file comes, and then it glides in', async () => {
    let come = (): void => undefined;
    const later = new Promise<void>((r) => (come = r));
    const { audio, ctx, go, bed } = await travel({ gate: (f) => (f.startsWith('spring') ? later : undefined) });
    const heard = await go(5, 100);
    expect(bed()).toBe(0);
    expect(heard.filter((n) => isCall(n) || n.startsWith('season-'))).toEqual([]);
    const before = new Set(ctx.sources);
    come();
    await soon();
    await vi.waitFor(async () => { await go(0.1, 100); expect(ctx.sources.some((s) => s.loop && !before.has(s))).toBe(true); });
    const loop = ctx.sources.find((s) => s.loop && !before.has(s))!;
    expect(loop.to!.gain.value, 'set to nothing').toBe(0);
    expect(loop.to!.gain.calls, 'and from there up').toEqual([{ how: 'target', to: 1, at: expect.any(Number), glide: 1.5 }]);
    expect(audio.lasting['season-spring']).toBeLessThan(0.3);
    await go(1.5, 100);
    expect(audio.lasting['season-spring']).toBeGreaterThan(0.5);
    expect(audio.lasting['season-spring']).toBeLessThan(0.9);
    await go(10, 100);
    expect(bed()).toBe(1);
  });

  it.each([[2, 0], [1, 1]])('a file that does not come %i times: silence, one complaint, one later try, and the rest is heard', async (fails, then) => {
    let n = 0;
    const { asked, go, bed } = await travel({ gate: (f) => (f === 'spring.bin' && n++ < fails ? 404 : undefined) });
    const heard = await go(20, 100);
    expect(heard.filter(isCall)).toEqual([]);
    expect(bed()).toBe(0);
    expect(asked.filter((f) => f === 'spring.bin'), 'not at once').toHaveLength(1);
    await go(25, 100);
    expect(asked.filter((f) => f === 'spring.bin')).toHaveLength(2);
    expect(bed()).toBe(then);
    await go(60, 100);
    expect(asked.filter((f) => f === 'spring.bin'), 'and never again').toHaveLength(2);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('a roof makes the bed softer and the calls silent, and in the open both come back', async () => {
    const { go, bed } = await travel();
    await go(10, 100);
    expect(bed()).toBe(1);
    await go(10, 140);
    expect(bed()).toBe(0.4);
    expect((await go(60, 140)).filter(isCall)).toEqual([]);
    expect((await go(30, 100)).filter(isCall).length).toBeGreaterThan(1);
    expect(bed()).toBe(1);
  });

  it('asks no sight line of its own', () => {
    const count = (paths: LevelPath[] | undefined): number => {
      const lv = level({ paths }), physics = new PhysicsWorld(lv);
      let n = 0;
      const p = new Places(lv, { terrain: physics.terrain, lineOfSight: (a, b) => (n++, physics.lineOfSight(a, b)) });
      for (let i = 0; i < 600; i++) p.ask(camera(0, 2, i), i / 10);
      return n;
    };
    expect(count(legs())).toBe(count(undefined));
  });

  it('in a fight the beds step back by 6 dB or more, the calls come half as often, and the beds return', async () => {
    const { ctx, go, warnHim } = await travel();
    await go(10, 100);
    const loop = ctx.sources.filter((s) => s.loop).find((s) => s.to!.gain.calls.some((c) => c.to === 1))!, world = loop.to!.to!.to!;
    const level = () => world.gain.calls.at(-1)?.to ?? 1;
    const calls = async (): Promise<number> => (await go(2, 100)).filter(isCall).length;
    expect(level()).toBe(1);
    let calm = 0, tense = 0;
    for (let i = 0; i < 40; i++) calm += await calls();
    warnHim();
    expect(20 * Math.log10(level())).toBeLessThanOrEqual(-6);
    for (let i = 0; i < 40; i++) {
      tense += await calls();
      warnHim();
    }
    expect(calm).toBeGreaterThan(20);
    expect(tense / calm).toBeGreaterThan(0.3);
    expect(tense / calm).toBeLessThan(0.72); // (over 80 s; the row above has 50 minutes of it)
    await go(8, 100);
    expect(level()).toBe(1);
  });

  it('none during a pause, nor a heap of them after it', async () => {
    const { go } = await travel();
    expect((await go(20, 100)).filter(isCall).length).toBeGreaterThan(8);
    expect(await go(60, 100, { paused: true })).toEqual([]);
    expect((await go(2, 100)).filter(isCall).length).toBeLessThan(5);
  });

  it('never the same take of a call twice running', async () => {
    const { ctx, go } = await travel();
    await go(3, 100);
    const from = ctx.sources.length;
    await go(60, 100);
    const takes = ctx.sources.slice(from).filter((s) => !s.loop).map((s) => (s.buffer as { nth: number }).nth);
    expect(takes.length).toBeGreaterThan(30);
    for (let i = 1; i < takes.length; i++) expect(takes[i], `${i}`).not.toBe(takes[i - 1]);
  });

  it('createAudio hands its seed on to them', async () => {
    const run = async (seed: number): Promise<string> => { const t = await travel({ seed }); await t.go(30, 100); return JSON.stringify(t.told.filter((c) => isCall(c.name))); };
    const first = await run(4);
    expect(await run(4)).toBe(first);
    expect(await run(5)).not.toBe(first);
  });
});

describe('a call is the least of all', () => {
  const cue = (name: SoundName, owner: number, more: Partial<Cue> = {}): Cue => ({ name, x: 0, y: 2, z: 103, owner, own: false, gain: 1, speed: 1, after: 0, ...more });
  const LOUD: SoundName[] = ['hit-body', 'blade-on-blade', 'land-hard', 'shuriken-wood', 'gate-shut', 'breath-burst'];
  const call = (gain = 1): Cue => cue('call-spring', -1, { gain });
  /** Spring's file is there, and `n` places are taken by loud sounds, or by calls among them. */
  async function engine(n: number, withCall: boolean, at = 100, first = call()) {
    fakeBrowser((k, v) => vi.stubGlobal(k, v), SOUND_NAMES, 2.5, 5);
    const lv = level(), e = new Engine(createSettings(), new Places(lv, new PhysicsWorld(lv)), 1);
    done.push(() => e.dispose());
    e.arm();
    e.load();
    window.dispatchEvent(new Event('click'));
    await vi.waitFor(() => expect(e.ready).toBe(true));
    const ctx = FakeContext.all[0];
    e.frame(camera(0, 2, at), false);
    await vi.waitFor(() => { e.play(first); expect(ctx.sources.filter((s) => !s.loop)).toHaveLength(1); });
    ctx.currentTime += 5; // (that one is over)
    const from = ctx.sources.length;
    if (withCall) e.play(call(50));
    for (let k = 0; k < n; k++) {
      if (k % LOUD.length === 0) ctx.currentTime += 0.1;
      e.play(cue(LOUD[k % LOUD.length], 100 + k, { own: true, gain: 4 }));
    }
    const all = () => ctx.sources.slice(from);
    expect(all()).toHaveLength(n + (withCall ? 1 : 0));
    return { e, ctx, all, stopped: () => all().flatMap((s, i) => (s.stopped ? [i] : [])) };
  }

  it('with every place taken it takes nobody’s, however loud it is', async () => {
    const { e, all, stopped } = await engine(24, false);
    e.play(call(1000));
    expect(all()).toHaveLength(24);
    expect(stopped()).toEqual([]);
  });

  it('with one place left it has that', async () => {
    const { e, all } = await engine(23, false);
    e.play(call());
    expect(all()).toHaveLength(24);
  });

  it.each([['warn-light', 1], ['warn-heavy', 1], ['sneak-earth', 0.01]] as const)('%s gets its place, and no other goes', async (name, gain) => {
    const { e, all, stopped } = await engine(23, true);
    e.play(cue(name, 5, { gain, own: name === 'sneak-earth' }));
    expect(all()).toHaveLength(25);
    expect(stopped(), 'the call, which was the first of them').toEqual([0]);
  });

  it('what passes over him slides from one ear to the other while it sounds, and the next in its place stands still', async () => {
    const { e, ctx, all } = await engine(0, false, 680, cue('call-autumn', -1, { z: 683 }));
    e.play(cue('call-geese', -1, { x: -20, y: 16, z: 680, to: { x: 20, z: 680 } }));
    const geese = all()[0], { calls: way } = geese.to!.to!.pan, now = ctx.currentTime;
    expect(way.map((c) => c.how)).toEqual(['set', 'ramp']);
    expect(Math.abs(way[0].to)).toBeGreaterThan(0.3);
    expect(way[1].to).toBeCloseTo(-way[0].to);
    expect(way[1].at - now).toBeCloseTo((geese.buffer as { duration: number }).duration, 1);
    e.play(cue('call-owl', -1, { x: 20, z: 680 }));
    expect(all()[1].to!.to!.pan.calls).toEqual([]);
  });

  it('one bird is not heard twice running, though each has two calls', async () => {
    const { e } = await engine(0, false), pick = e as unknown as { another(b: { last: number; before: number }, takes: number, kin?: number): number };
    for (let last = 0; last < 14; last++) for (let i = 0; i < 40; i++) {
      const before = (last + 2) % 14, n = pick.another({ last, before }, 14, SOUNDS['call-summer'].kin);
      expect([last >> 1, before >> 1]).not.toContain(n >> 1);
    }
  });

  it('nor does a fifth call take the place of another', async () => {
    const { e, ctx, all, stopped } = await engine(0, false);
    for (let i = 0; i < 6; i++) {
      ctx.currentTime += 0.1;
      e.play(call(1 + i));
    }
    expect(all()).toHaveLength(4);
    expect(stopped()).toEqual([]);
  });
});
