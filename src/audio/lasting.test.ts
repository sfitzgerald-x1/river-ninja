import { describe, expect, it } from 'vitest';
import type { CharacterView, FireZoneView, Level, River, Solid } from '../core/contract';
import { box3, v3, type Vec3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { terrainFromFn } from '../core/terrain';
import { makeTestLevel } from '../core/testLevel';
import { camera } from './fakeAudio.testkit';
import { GLIDE, LASTING, Places, fade, type Heard } from './lasting';
import { CIRCLE, SOUNDS, dB, type LastingName } from './sounds';

/** An empty plain at height 0, 160 m each way. */
function plain(more: Partial<Level> = {}, height: (x: number, z: number) => number = () => 0): Level {
  return { ...makeTestLevel(), solids: [], zones: [], rivers: [], falls: [], decor: [], terrain: terrainFromFn(-160, -160, 2, 161, 161, height), ...more };
}
const places = (level: Level): Places => new Places(level, new PhysicsWorld(level));
const at = (p: Places, x: number, y: number, z: number, me?: Heard, fires?: FireZoneView[], now = 0): Places => {
  p.ask(camera(x, y, z), now, me, fires);
  return p;
};
const river = (width: number, flow = 1.5): River => ({ points: [{ x: -100, y: 0 }, { x: 100, y: 0 }], widths: [width, width], surfaceY: [0, 0], flow });
/** As loud as it is heard, in dB. */
const level = (p: Places, n: LastingName): number => SOUNDS[n].level + 20 * Math.log10(p.loud[n]);
const trees = (kind: Level['decor'][number]['kind'], n: number, x = 0, z = 0): Level['decor'] => Array.from({ length: n }, (_, i) => ({ id: i + 1, kind, pos: v3(x, 0, z), yaw: 0, scale: 1, seed: 1 }));
const fire = (x: number, more: Partial<FireZoneView> = {}): FireZoneView => ({ id: 1, pos: v3(x, 0, 0), radius: 1, age: 1, duration: 4, faction: 'enemy', ...more });

it('every lasting sound of the table is asked for once and has its glide', () => {
  expect(new Set(LASTING).size).toBe(18);
  expect(Object.keys(GLIDE).sort()).toEqual([...LASTING].sort());
  for (const n of LASTING) expect(SOUNDS[n], n).toBeDefined();
  expect(Object.keys(places(plain()).loud).sort()).toEqual([...LASTING].sort());
});

describe('water', () => {
  it('a river at 1, 5, 10 and 20 m from its bank', () => {
    const p = places(plain({ rivers: [river(10)] }));
    expect(at(p, 0, 0, 6).loud.river).toBe(1);
    expect(at(p, 0, 0, 10).loud.river).toBe(1);
    expect(at(p, 0, 0, 15).loud.river).toBeCloseTo(0.5765, 3);
    expect(at(p, 0, 0, 25).loud.river).toBeCloseTo(0.0824, 3);
    expect(at(p, 0, 0, 29.1).loud.river).toBe(0);
    expect(at(p, 0, 0, 6).loud.stream, 'no stream in it').toBe(0);
  });

  it('a stream at 1, 5, 10 and 17 m from its bank, and no river in it', () => {
    const p = places(plain({ rivers: [river(3)] }));
    expect(at(p, 0, 0, 2.5).loud.stream).toBe(1);
    expect(at(p, 0, 0, 9.5).loud.stream).toBe(1);
    expect(at(p, 0, 0, 14.5).loud.stream).toBeCloseTo(fade(13, 8, 20), 3);
    expect(at(p, 0, 0, 22.5).loud.stream).toBe(0);
    for (const z of [2.5, 14.5]) expect(at(p, 0, 0, z).loud.river).toBe(0);
  });

  it('between the two it is some of each, without a step as it widens, and never louder than one', () => {
    const both = (width: number): number[] => { const { loud } = at(places(plain({ rivers: [river(width)] })), 0, 0, width / 2 + 1); return [loud.stream, loud.river]; };
    expect(both(3.5)).toEqual([1, 0]);
    expect(both(4.75)[0]).toBeCloseTo(0.25);
    expect(both(4.75)[1]).toBeCloseTo(0.5);
    expect(both(6)).toEqual([0, 1]);
    for (let w = 3; w < 7; w += 0.1) expect(Math.abs(both(w + 0.1)[1] - both(w)[1]), `${w} m`).toBeLessThan(0.05);
  });

  it('a stream on his left and a river on his right are heard each from its own side; right at a mouth the river masks the brook', () => {
    const along = (x: number, width: number): River => ({ points: [{ x, y: -100 }, { x, y: 100 }], widths: [width, width], surfaceY: [0, 0], flow: 1.5 });
    for (const rivers of [[along(-10, 3), along(18, 10)], [along(18, 10), along(-10, 3)]]) {
      const p = at(places(plain({ rivers })), 0, 0, 0);
      expect(p.loud.stream).toBeGreaterThan(0);
      expect(p.loud.river).toBeGreaterThan(0);
      expect(p.side.stream).toBeCloseTo(-1);
      expect(p.side.river).toBeCloseTo(1);
    }
    const mouth = at(places(plain({ rivers: [along(-4, 3), along(8, 10)] })), 0, 0, 0);
    expect(mouth.loud.river).toBe(1);
    expect(mouth.loud.stream).toBe(0);
  });

  it('the bank of a wide river counts, not its middle; on the water it is all round him', () => {
    const p = places(plain({ rivers: [river(60)] }));
    expect(at(p, 0, 0, 32).loud.river).toBe(1); // 32 m from the middle, beyond its reach
    expect(at(p, 0, 2, 12).loud.river).toBe(1);
    expect(p.side.river).toBeCloseTo(0);
  });

  it('louder with its flow; a pond is silent, wide or narrow', () => {
    for (const [name, width] of [['river', 10], ['stream', 3]] as const) {
      const loud = (flow: number) => at(places(plain({ rivers: [river(width, flow)] })), 0, 0, width / 2 + 1).loud[name];
      expect(loud(1.4), name).toBeGreaterThan(loud(0.5));
      expect(loud(0.5), name).toBeGreaterThan(0);
      expect(loud(0), name).toBe(0);
    }
  });

  it('the grid answers as a plain search over a winding river does', () => {
    const r: River = { points: [{ x: -90, y: -70 }, { x: -20, y: 10 }, { x: 15, y: -40 }, { x: 80, y: 60 }], widths: [4, 20, 8, 30], surfaceY: [5, 3, 3, 0], flow: 1.5 };
    const p = places(plain({ rivers: [r] }));
    const some = { river: 0, stream: 0 };
    for (let x = -110; x < 110; x += 6.7)
      for (let z = -110; z < 110; z += 6.7) {
        const best = { river: 0, stream: 0 };
        for (let i = 1; i < r.points.length; i++) {
          const [a, b] = [r.points[i - 1], r.points[i]];
          const [ex, ez] = [b.x - a.x, b.y - a.y];
          const t = Math.min(1, Math.max(0, ((x - a.x) * ex + (z - a.y) * ez) / (ex * ex + ez * ez)));
          const width = r.widths[i - 1] + (r.widths[i] - r.widths[i - 1]) * t;
          const flat = Math.max(0, Math.hypot(x - a.x - ex * t, z - a.y - ez * t) - width / 2);
          const d = Math.hypot(flat, r.surfaceY[i - 1] + (r.surfaceY[i] - r.surfaceY[i - 1]) * t - 4);
          const share = Math.min(1, Math.max(0, (width - 3.5) / 2.5));
          best.river = Math.max(best.river, fade(d, 7, 24) * share);
          best.stream = Math.max(best.stream, fade(d, 8, 20) * (1 - share));
        }
        best.stream *= 1 - best.river;
        at(p, x, 4, z);
        for (const n of ['river', 'stream'] as const) {
          expect(p.loud[n], `${n} at ${x}, ${z}`).toBeCloseTo(best[n], 9);
          if (best[n] > 0) some[n]++;
        }
      }
    expect(some.river).toBeGreaterThan(100);
    expect(some.stream).toBeGreaterThan(5);
  });

  const falls = (drop: number, halfWidth: number): Partial<Level> => ({ falls: [{ lip: v3(0, drop, 0), foot: v3(0, 0, 0), dir: { x: 1, z: 0 }, halfWidth, drop }] });
  it('a waterfall at 1, 5, 20 and 40 m, halfway up as well as at its foot', () => {
    const p = places(plain(falls(10, 5)));
    for (const y of [0, 5, 10]) {
      expect(at(p, 1, y, 0).loud['waterfall-near']).toBe(1);
      expect(at(p, 5, y, 0).loud['waterfall-near']).toBe(1);
      expect(at(p, 20, y, 0).loud['waterfall-near']).toBeCloseTo(0.825, 3);
      expect(at(p, 40, y, 0).loud['waterfall-near']).toBeCloseTo(0.0375, 3);
    }
    expect(at(p, 42.1, 0, 0).loud['waterfall-near']).toBe(0);
  });

  it('from afar only the far one; coming up to it, the near one takes over', () => {
    const p = places(plain(falls(10, 5)));
    const far = (x: number) => at(p, x, 0, 0).loud['waterfall-far'];
    expect(far(121)).toBe(0);
    expect(far(100)).toBeGreaterThan(0);
    expect(far(60)).toBeGreaterThan(far(100));
    expect(p.loud['waterfall-near']).toBe(0);
    expect(at(p, 60, 0, 0).loud['waterfall-near']).toBe(0);
    expect(far(40)).toBeCloseTo(0.7655, 3);
    expect(p.loud['waterfall-far']).toBeGreaterThan(p.loud['waterfall-near']);
    expect(far(5)).toBeCloseTo(0.15, 6);
    expect(p.loud['waterfall-near']).toBe(1);
    expect(at(p, 60, 0, 0).side['waterfall-far']).toBeCloseTo(-1);
    expect(at(p, 25, 0, 0).side['waterfall-near']).toBeCloseTo(-1);
  });

  it('a high fall is heard over the river it feeds, from 15 m before it and the ear 6 m behind him', () => {
    const p = at(places(plain({ rivers: [river(6, 1.4)], ...falls(24, 1.5) })), 0, 2.6, 21);
    expect(p.loud.river).toBeGreaterThan(0);
    expect(level(p, 'waterfall-near')).toBeGreaterThan(level(p, 'river') + 3);
  });

  it('at its foot it is more than 3 dB over the river, though both are at their loudest there', () => {
    const p = at(places(plain({ rivers: [river(10)], ...falls(10, 5) })), 6, 2, 0);
    expect([p.loud.river, p.loud['waterfall-near']]).toEqual([1, 1]);
    expect(level(p, 'waterfall-near')).toBeGreaterThan(level(p, 'river') + 3);
  });

  it('louder with its drop and its width', () => {
    for (const [n, x] of [['waterfall-near', 15], ['waterfall-far', 60]] as const) {
      const loud = (drop: number, half: number) => at(places(plain(falls(drop, half))), x, 0, 0).loud[n];
      expect(loud(6, 2), n).toBeGreaterThan(loud(3, 2));
      expect(loud(3, 4), n).toBeGreaterThan(loud(3, 2));
    }
  });
});

describe('fires', () => {
  it('a camp fire at 1, 5, 10 and 20 m, and no other decor', () => {
    const decor: Level['decor'] = [{ id: 1, kind: 'campfire', pos: v3(), yaw: 0, scale: 1, seed: 1 }, { id: 2, kind: 'stoneLantern', pos: v3(60, 0, 0), yaw: 0, scale: 1, seed: 1 }];
    const p = places(plain({ decor }));
    expect(at(p, 1, 0, 0).loud.campfire).toBe(1);
    expect(at(p, 5, 0, 0).loud.campfire).toBe(1);
    expect(at(p, 10, 0, 0).loud.campfire).toBeCloseTo(0.5091, 3);
    expect(at(p, 20, 0, 0).loud.campfire).toBe(0);
    expect(at(p, 60, 0, 0).loud.campfire).toBe(0);
  });

  it('burning ground at 1, 5, 10 and 20 m from its edge', () => {
    const p = places(plain());
    const loud = (d: number) => at(p, 0, 0, 0, undefined, [fire(1 + d)]).loud['fire-zone'];
    expect(loud(1)).toBe(1);
    expect(loud(5)).toBe(1);
    expect(loud(10)).toBeCloseTo(0.5765, 3);
    expect(loud(20)).toBeCloseTo(0.0824, 3);
    expect(at(p, 0, 0, 0).loud['fire-zone']).toBe(0);
  });

  it('only what is lit: by `lit` where it is given, else by its time', () => {
    const p = places(plain());
    const loud = (more: Partial<FireZoneView>) => at(p, 0, 0, 0, undefined, [fire(3, more)]).loud['fire-zone'];
    expect(loud({ age: 0.4, dangerStart: 0.5 })).toBe(0);
    expect(loud({ age: 0.5, dangerStart: 0.5 })).toBe(1);
    expect(loud({ age: 0.4, dangerStart: 0.5, lit: true })).toBe(1);
    expect(loud({ age: 2, dangerStart: 0.5, lit: false })).toBe(0);
  });

  it('several: more than the nearest alone, less than their sum, from the nearest’s side', () => {
    const p = places(plain());
    const one = at(p, 0, 0, 0, undefined, [fire(11)]).loud['fire-zone'];
    expect(p.side['fire-zone']).toBeCloseTo(1);
    const two = at(p, 0, 0, 0, undefined, [fire(11), fire(-11)]).loud['fire-zone'];
    expect(two).toBeGreaterThan(one);
    expect(two).toBeLessThan(2 * one * 0.8);
    expect(p.side['fire-zone']).toBeCloseTo(0);
    at(p, 0, 0, 0, undefined, [fire(-16), fire(7)]);
    expect(p.side['fire-zone']).toBeGreaterThan(0.5);
  });
});

describe('his powers', () => {
  it('only while he is in them', () => {
    const p = places(plain());
    const me = (more: Partial<Heard>) => at(p, 0, 0, 0, { pos: v3(), ...more } as Heard).loud;
    expect(me({ berserk: true })).toMatchObject({ 'berserk-on': 1, 'phase-on': 0, 'breath-charge': 0 });
    expect(me({ phased: true })).toMatchObject({ 'berserk-on': 0, 'phase-on': 1, 'breath-charge': 0 });
    expect(me({ fireCharge: { level: 1, progress: 0, holding: true } })).toMatchObject({ 'berserk-on': 0, 'phase-on': 0, 'breath-charge': 0.7, 'breath-charge-2': 0, 'breath-charge-3': 0 });
    expect(me({ fireCharge: { level: 1, progress: 0, holding: false } })['breath-charge']).toBe(0);
    expect(me({ fireCharge: { level: 2, progress: 0.5, holding: true } })).toMatchObject({ 'breath-charge': 0, 'breath-charge-2': 0.85, 'breath-charge-3': 0 });
    me({}); // (he lets go: from one charge to the next it would take its time)
    expect(me({ fireCharge: { level: 3, progress: 1, holding: true } })).toMatchObject({ 'breath-charge': 0, 'breath-charge-2': 0, 'breath-charge-3': 1 });
    expect(at(p, 0, 0, 0).loud).toMatchObject({ 'berserk-on': 0, 'phase-on': 0, 'breath-charge': 0 });
  });

  it('his charged circle: the fire gathers as long as there is any in it, and a charge without it is silent', () => {
    const p = places(plain()), [one, two, three] = CIRCLE.gathers;
    const me = (more: Partial<Heard>) => at(p, 0, 0, 0, { pos: v3(), anim: 'chargeWindup', ...more } as Heard).loud;
    expect(me({ swirlFire: 1, fireCharge: { level: 1, progress: 0, holding: true } })).toMatchObject({ [one]: 0.7, [two]: 0, [three]: 0 });
    me({});
    expect(me({ swirlFire: 3 })).toMatchObject({ [one]: 0, [two]: 0, [three]: 1 });
    // (the HUD tells of a charge, but there is no fire in his circle: he was hit, dodged, let go, or swims)
    expect(me({ fireCharge: { level: 3, progress: 1, holding: true } })).toMatchObject({ [one]: 0, [two]: 0, [three]: 0 });
    for (const n of CIRCLE.gathers) expect(3 * GLIDE[n][1], `${n}: s until it is gone`).toBeLessThanOrEqual(0.15 + 1e-9);
  });

  it('the held breath grows in one line: no charge begins with a jump or a gap, and one takes over from the other little by little', () => {
    const p = places(plain());
    const names = ['breath-charge', 'breath-charge-2', 'breath-charge-3'] as const;
    let last = 0;
    let both = 0;
    for (let i = 0; i < 60; i++) {
      const charge = 1 + Math.floor(i / 20), progress = (i % 20) / 20; // (a second for each)
      const { loud } = at(p, 0, 0, 0, { pos: v3(), fireCharge: { level: charge, progress, holding: true } } as Heard, undefined, 100 + i / 20);
      const power = names.reduce((s, n) => s + (loud[n] * dB(SOUNDS[n].level)) ** 2, 0);
      if (names.filter((n) => loud[n] > 0.1).length === 2) both++;
      if (last) expect([power > last * 0.95, power < last * 1.12], `step ${i}: ${power / last}`).toEqual([true, true]);
      last = power;
    }
    expect(both, 'two of 0.3 s').toBeGreaterThanOrEqual(8);
    expect(at(p, 0, 0, 0, { pos: v3() } as Heard, undefined, 103.05).loud, 'and gone at once').toMatchObject({ 'breath-charge': 0, 'breath-charge-2': 0, 'breath-charge-3': 0 });
  });
});

describe('wind', () => {
  /** After one whole round of its sight lines: in bamboo, in leaves, over snow. */
  const winds = (level: Level, pos: Vec3): [number, number, number] => {
    const p = places(level);
    for (let i = 0; i < 5; i++) p.ask(camera(), i * 0.25, { pos } as CharacterView);
    return [p.loud['wind-bamboo'], p.loud['wind-leaves'], p.loud['wind-snow']];
  };
  /** All of it, whatever it blows through. */
  const wind = (level: Level, pos: Vec3): number => winds(level, pos).reduce((a, b) => a + b);
  const snowy = (line: number, full: number): Partial<Level> => ({ backdrop: { ...makeTestLevel().backdrop, snow: { line, full } } });
  const wall = (id: number, box: Solid['box']): Solid => ({ id, box, material: 'stone' });

  it('a breath in the open plain; more high above the land, on a ridge and in the snow', () => {
    const flat = wind(plain(), v3());
    expect(flat).toBeCloseTo(0.12);
    expect(wind(plain(), v3(0, 20, 0))).toBeGreaterThan(4 * flat);
    const slope = wind(plain({}, (x) => -x / 2), v3());
    expect(wind(plain({}, (x) => -Math.abs(x) / 2), v3())).toBeGreaterThan(3 * slope);
    const snow = (line: number) => wind(plain(snowy(line, line + 10)), v3());
    expect(snow(-10)).toBeCloseTo(flat + 0.23);
    expect(snow(1)).toBeCloseTo(flat);
  });

  it('in bamboo, in leaves or over snow, by what stands around the ear; on bare ground, in leaves', () => {
    const near = (got: number[], want: number[]) => got.forEach((v, i) => expect(v, `${got}`).toBeCloseTo(want[i], 6));
    near(winds(plain(), v3()), [0, 0.12, 0]);
    near(winds(plain({ decor: trees('bamboo', 12) }), v3()), [0.12, 0, 0]);
    for (const kind of ['blossom', 'maple', 'pine'] as const) near(winds(plain({ decor: trees(kind, 12) }), v3()), [0, 0.12, 0]);
    near(winds(plain({ decor: [...trees('bamboo', 9), ...trees('maple', 3)] }), v3()), [0.09, 0.03, 0]);
    near(winds(plain({ decor: trees('rock', 12) }), v3()), [0, 0.12, 0]);
    // the ear stands in the square from 0 to 32 m: the one beside it counts, the next but one does not
    near(winds(plain({ decor: trees('bamboo', 12, 40, -20) }), v3()), [0.12, 0, 0]);
    near(winds(plain({ decor: trees('bamboo', 12, 70) }), v3()), [0, 0.12, 0]);
    // snow takes its share of either
    near(winds(plain({ decor: trees('bamboo', 12), ...snowy(-10, 0) }), v3()), [0, 0, 0.35]);
    near(winds(plain({ decor: trees('bamboo', 12), ...snowy(-10, 10) }), v3()), [0.1175, 0, 0.1175]);
  });

  it('each of the three is sheltered by walls and by a roof', () => {
    const roof = [wall(3, box3(-5, 4, -5, 5, 5, 5))];
    const walls = [wall(1, box3(-4, 0, -20, -3, 5, 20)), wall(2, box3(3, 0, -20, 4, 5, 20))];
    for (const [i, more] of [{ decor: trees('bamboo', 12) }, { decor: trees('pine', 12) }, snowy(-10, 0)].entries())
      for (const solids of [roof, walls]) {
        const free = winds(plain(more), v3())[i];
        expect(free).toBeGreaterThan(0.1);
        expect(winds(plain({ ...more, solids }), v3())[i]).toBeLessThan(free / 5);
      }
  });

  it('nearly none between walls and under a roof, less beside one wall', () => {
    const flat = wind(plain(), v3());
    const west = wall(1, box3(-4, 0, -20, -3, 5, 20));
    const east = wall(2, box3(3, 0, -20, 4, 5, 20));
    const beside = wind(plain({ solids: [west] }), v3());
    expect(beside).toBeLessThan(flat);
    expect(beside).toBeGreaterThan(flat / 2);
    expect(wind(plain({ solids: [west, east] }), v3())).toBeLessThan(flat / 5);
    expect(wind(plain({ solids: [wall(3, box3(-5, 4, -5, 5, 5, 5))] }), v3())).toBeLessThan(flat / 5);
  });

  it('asks for four sight lines a second at most', () => {
    const level = plain();
    const physics = new PhysicsWorld(level);
    let asked = 0;
    const p = new Places(level, { terrain: physics.terrain, lineOfSight: (a, b) => (asked++, physics.lineOfSight(a, b)) });
    for (let i = 0; i < 1000; i++) p.ask(camera(i / 10), i / 100);
    expect(asked).toBeGreaterThan(20);
    expect(asked).toBeLessThanOrEqual(41);
  });
});

describe('weather', () => {
  const under = (solids: Solid[], weather?: Heard['weather']): number[] => {
    const p = places(plain({ solids }));
    for (let i = 0; i < 5; i++) p.ask(camera(), i * 0.25, { pos: v3(), weather } as Heard);
    return [p.loud.rain, p.loud.storm];
  };

  it('rain or storm, never both; dry without it', () => {
    expect(under([], 'rain')).toEqual([1, 0]);
    expect(under([], 'storm')).toEqual([0, 1]);
    expect(under([])).toEqual([0, 0]);
    expect(at(places(plain()), 0, 0, 0).loud).toMatchObject({ rain: 0, storm: 0 });
  });

  it('softer under a roof', () => {
    const roof: Solid[] = [{ id: 1, box: box3(-5, 4, -5, 5, 5, 5), material: 'wood' }];
    expect(under(roof, 'rain')).toEqual([0.25, 0]);
    expect(under(roof, 'storm')).toEqual([0, 0.25]);
  });

  it('is taken up on the next question, between two of the wind’s sight lines too', () => {
    const p = places(plain());
    const loud = (now: number, weather?: Heard['weather']) => { p.ask(camera(), now, { pos: v3(), weather } as Heard); return [p.loud.rain, p.loud.storm]; };
    expect(loud(0)).toEqual([0, 0]);
    expect(loud(0.01, 'rain')).toEqual([1, 0]);
    expect(loud(0.02, 'storm')).toEqual([0, 1]);
    expect(loud(0.03)).toEqual([0, 0]);
  });
});

describe('asking', () => {
  it('changes nothing in the level', () => {
    const level = makeTestLevel();
    const before = JSON.stringify(level);
    const p = places(level);
    for (let i = 0; i < 200; i++) p.ask(camera(0, 3, i), i / 10, { pos: v3(0, 0, i) } as CharacterView, [fire(3)]);
    expect(JSON.stringify(level)).toBe(before);
  });

  it('takes well under 0.05 ms among 2,000 stretches of river and 3,000 pieces of decor', () => {
    const rivers = Array.from({ length: 20 }, (_, k): River => {
      const points = Array.from({ length: 101 }, (_u, i) => ({ x: -500 + i * 10, y: k * 50 + 8 * Math.sin(i) }));
      return { points, widths: points.map(() => 8), surfaceY: points.map(() => 0), flow: 1.4 };
    });
    const decor = Array.from({ length: 3000 }, (_, i): Level['decor'][number] => ({ id: i, kind: i % 20 ? 'pine' : 'campfire', pos: v3((i * 37) % 1000 - 500, 0, (i * 91) % 1000), yaw: 0, scale: 1, seed: 1 }));
    const p = places(plain({ rivers, decor }));
    const m = camera();
    const go = (n: number) => {
      for (let i = 0; i < n; i++) {
        m[12] = (i * 13) % 900 - 450;
        m[14] = (i * 7) % 900;
        p.ask(m, i / 10);
      }
    };
    go(5000);
    const t = performance.now();
    go(20_000);
    expect((performance.now() - t) / 20_000).toBeLessThan(0.05);
  });
});
