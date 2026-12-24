import { describe, expect, it } from 'vitest';
import type { CharacterView, FireZoneView, Level, River, Solid } from '../core/contract';
import { box3, v3, type Vec3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { terrainFromFn } from '../core/terrain';
import { makeTestLevel } from '../core/testLevel';
import { camera } from './fakeAudio.testkit';
import { Places, fade, type Heard } from './lasting';
import { SOUNDS } from './sounds';

/** An empty plain at height 0, 160 m each way. */
function plain(more: Partial<Level> = {}, height: (x: number, z: number) => number = () => 0): Level {
  return { ...makeTestLevel(), solids: [], zones: [], rivers: [], falls: [], decor: [], terrain: terrainFromFn(-160, -160, 2, 161, 161, height), ...more };
}
const places = (level: Level): Places => new Places(level, new PhysicsWorld(level));
const at = (p: Places, x: number, y: number, z: number, me?: Heard, fires?: FireZoneView[]): Places => {
  p.ask(camera(x, y, z), 0, me, fires);
  return p;
};
const river = (width: number, flow = 1.5): River => ({ points: [{ x: -100, y: 0 }, { x: 100, y: 0 }], widths: [width, width], surfaceY: [0, 0], flow });
const fire = (x: number, more: Partial<FireZoneView> = {}): FireZoneView => ({ id: 1, pos: v3(x, 0, 0), radius: 1, age: 1, duration: 4, faction: 'enemy', ...more });

describe('water', () => {
  it('a river at 1, 5, 10 and 20 m from its bank', () => {
    const p = places(plain({ rivers: [river(10)] }));
    expect(at(p, 0, 0, 6).loud.river).toBe(1);
    expect(at(p, 0, 0, 10).loud.river).toBe(1);
    expect(at(p, 0, 0, 15).loud.river).toBeCloseTo(0.56, 3);
    expect(at(p, 0, 0, 25).loud.river).toBeCloseTo(0.0467, 3);
    expect(at(p, 0, 0, 27.1).loud.river).toBe(0);
  });

  it('the bank of a wide river counts, not its middle; on the water it is all round him', () => {
    const p = places(plain({ rivers: [river(60)] }));
    expect(at(p, 0, 0, 32).loud.river).toBe(1); // 32 m from the middle, beyond its reach
    expect(at(p, 0, 2, 12).loud.river).toBe(1);
    expect(p.side.river).toBeCloseTo(0);
  });

  it('louder with its flow; a pond is silent', () => {
    const loud = (flow: number) => at(places(plain({ rivers: [river(10, flow)] })), 0, 0, 8).loud.river;
    expect(loud(1.4)).toBeGreaterThan(loud(0.5));
    expect(loud(0.5)).toBeGreaterThan(0);
    expect(loud(0)).toBe(0);
  });

  it('the grid answers as a plain search over a winding river does', () => {
    const r: River = { points: [{ x: -90, y: -70 }, { x: -20, y: 10 }, { x: 15, y: -40 }, { x: 80, y: 60 }], widths: [4, 20, 8, 30], surfaceY: [5, 3, 3, 0], flow: 1.5 };
    const p = places(plain({ rivers: [r] }));
    let some = 0;
    for (let x = -110; x < 110; x += 6.7)
      for (let z = -110; z < 110; z += 6.7) {
        let best = 0;
        for (let i = 1; i < r.points.length; i++) {
          const [a, b] = [r.points[i - 1], r.points[i]];
          const [ex, ez] = [b.x - a.x, b.y - a.y];
          const t = Math.min(1, Math.max(0, ((x - a.x) * ex + (z - a.y) * ez) / (ex * ex + ez * ez)));
          const flat = Math.max(0, Math.hypot(x - a.x - ex * t, z - a.y - ez * t) - (r.widths[i - 1] + (r.widths[i] - r.widths[i - 1]) * t) / 2);
          best = Math.max(best, fade(Math.hypot(flat, r.surfaceY[i - 1] + (r.surfaceY[i] - r.surfaceY[i - 1]) * t - 4), 7, 22));
        }
        expect(at(p, x, 4, z).loud.river, `${x}, ${z}`).toBeCloseTo(best, 9);
        if (best > 0) some++;
      }
    expect(some).toBeGreaterThan(100);
  });

  const falls = (drop: number, halfWidth: number): Partial<Level> => ({ falls: [{ lip: v3(0, drop, 0), foot: v3(0, 0, 0), dir: { x: 1, z: 0 }, halfWidth, drop }] });
  it('a waterfall at 1, 5, 20 and 40 m, halfway up as well as at its foot', () => {
    const p = places(plain(falls(10, 5)));
    for (const y of [0, 5, 10]) {
      expect(at(p, 1, y, 0).loud.waterfall).toBe(1);
      expect(at(p, 5, y, 0).loud.waterfall).toBe(1);
      expect(at(p, 20, y, 0).loud.waterfall).toBeCloseTo(0.8571, 3);
      expect(at(p, 40, y, 0).loud.waterfall).toBeCloseTo(0.2143, 3);
    }
    expect(at(p, 61, 0, 0).loud.waterfall).toBe(0);
  });

  it('a high fall is heard over the river it feeds, from 15 m before it and the ear 6 m behind him', () => {
    const p = at(places(plain({ rivers: [river(6, 1.4)], ...falls(24, 1.5) })), 0, 2.6, 21);
    const dB = (n: 'river' | 'waterfall') => SOUNDS[n].level + 20 * Math.log10(p.loud[n]);
    expect(p.loud.river).toBeGreaterThan(0);
    expect(dB('waterfall')).toBeGreaterThan(dB('river') + 3);
  });

  it('louder with its drop and its width', () => {
    const loud = (drop: number, half: number) => at(places(plain(falls(drop, half))), 15, 0, 0).loud.waterfall;
    expect(loud(6, 2)).toBeGreaterThan(loud(3, 2));
    expect(loud(3, 4)).toBeGreaterThan(loud(3, 2));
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
    expect(me({ fireCharge: { level: 1, progress: 0, holding: true } })).toMatchObject({ 'berserk-on': 0, 'phase-on': 0, 'breath-charge': 1 });
    expect(me({ fireCharge: { level: 1, progress: 0, holding: false } })['breath-charge']).toBe(0);
    expect(at(p, 0, 0, 0).loud).toMatchObject({ 'berserk-on': 0, 'phase-on': 0, 'breath-charge': 0 });
  });
});

describe('wind', () => {
  /** After one whole round of its sight lines. */
  const wind = (level: Level, pos: Vec3): number => {
    const p = places(level);
    for (let i = 0; i < 5; i++) p.ask(camera(), i * 0.25, { pos } as CharacterView);
    return p.loud.wind;
  };
  const wall = (id: number, box: Solid['box']): Solid => ({ id, box, material: 'stone' });

  it('a breath in the open plain; more high above the land, on a ridge and in the snow', () => {
    const flat = wind(plain(), v3());
    expect(flat).toBeCloseTo(0.12);
    expect(wind(plain(), v3(0, 20, 0))).toBeGreaterThan(4 * flat);
    const slope = wind(plain({}, (x) => -x / 2), v3());
    expect(wind(plain({}, (x) => -Math.abs(x) / 2), v3())).toBeGreaterThan(3 * slope);
    const snow = (line: number) => wind(plain({ backdrop: { ...makeTestLevel().backdrop, snow: { line, full: line + 10 } } }), v3());
    expect(snow(-10)).toBeCloseTo(flat + 0.23);
    expect(snow(1)).toBeCloseTo(flat);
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
