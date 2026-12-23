// Every rule for ground that slows, each with a small level that breaks it and nothing else: none passes for lack of a case.
import { describe, expect, it } from 'vitest';
import type { Growth, Hunt, Level, Zone } from '../core/contract';
import { box3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { terrainFromFn } from '../core/terrain';
import { denseDepth } from '../mechanics/shared/growth';
import { growthDepth, growthReport } from './growthRules';

const square = (r: number, x = 0, z = 0) => [{ x: x - r, z: z - r }, { x: x + r, z: z - r }, { x: x + r, z: z + r }, { x: x - r, z: z + r }];
const base = (over: Partial<Level> = {}, ground: (x: number, z: number) => number = () => 0): Level => ({
  terrain: terrainFromFn(-60, -60, 2, 61, 61, ground), solids: [], zones: [], rivers: [], decor: [], forts: [], checkpoints: [],
  spawns: { player: { x: 50, y: 0, z: 50 }, playerYaw: 0, enemies: [] },
  paths: [{ id: 'way', width: 3, surface: 'earth', points: [{ x: -40, y: 0, z: 0 }, { x: 0, y: 0, z: 4 }, { x: 40, y: 0, z: 0 }] }],
  ...over,
}) as unknown as Level;
const growth = (o: Partial<Growth> = {}): Growth => ({ id: 1, bounds: square(25), trails: ['way'], trailHalf: 2, clearings: [{ pos: { x: 10, y: 0, z: -12 }, radius: 4 }], ...o });
const boxes = (list: [number, number, number, number][], top = 8.5): Zone[] => list.map(([x0, z0, x1, z1], i) => ({ id: i + 1, kind: 'thicket', dense: true, tag: 'wood', box: box3(x0, -0.5, z0, x1, top, z1) }) as Zone);
const only = (L: Level) => growthReport(L).problems;

describe('the rules for ground that slows', () => {
  it('a sound growth and a sound wood of overlapping boxes pass, and their shares are given', () => {
    const g = growthReport(base({ growths: [growth()] }));
    expect(g.problems).toEqual([]);
    expect(g.shares).toHaveLength(1);
    expect(g.shares[0].full).toBeGreaterThan(0.5);
    const b = growthReport(base({ zones: boxes([[-20, -20, 4, 20], [-4, -20, 20, 20]]) }));
    expect(b.problems).toEqual([]);
    expect(b.shares[0].full).toBeGreaterThan(0.7);
  });
  it('reads the same depth as the rule the player is slowed by', () => {
    const L = base({ hunts: [{ ...growth(), denseOffTrail: true } as Hunt] }), physics = new PhysicsWorld(L);
    for (let x = -30; x <= 30; x += 1.7) for (let z = -30; z <= 30; z += 1.7) expect(growthDepth(L, growth(), x, z)).toBeCloseTo(denseDepth({ level: L, physics }, { x, y: 0, z }), 6);
  });
  it('ids', () => expect(only(base({ growths: [growth(), growth({ bounds: square(5, -45, -45), trails: [] })] }))).toEqual(['growth: duplicate id 1']));
  it('an outline that crosses itself, or has no area', () => {
    const [a, b, c, d] = square(25);
    expect(only(base({ growths: [growth({ bounds: [a, c, b, d] })] })).join()).toContain('crosses itself');
    expect(only(base({ growths: [growth({ bounds: [a, b] })] })).join()).toContain('2 corners');
  });
  it('a trail that is no path, or two', () => {
    expect(only(base({ growths: [growth({ trails: ['nowhere'] })] })).join()).toContain("'nowhere' names 0 paths");
    const L = base({ growths: [growth()] });
    L.paths!.push({ ...L.paths![0] });
    expect(only(L).join()).toContain("'way' names 2 paths");
  });
  it('the same ground as a dense hunt; a hunt that is not dense, or lies elsewhere, is no matter', () => {
    const h = (o: Partial<Hunt>) => ({ ...growth(), id: 7, denseOffTrail: true, ...o }) as Hunt;
    expect(only(base({ growths: [growth()], hunts: [h({})] })).join()).toContain('the same ground as dense hunt 7');
    expect(only(base({ growths: [growth()], hunts: [h({ denseOffTrail: false })] }))).toEqual([]);
    expect(only(base({ growths: [growth({ bounds: square(8, -30, -30), trails: [] })], hunts: [h({ bounds: square(8, 30, 30) })] }))).toEqual([]);
  });
  const arena = { forts: [{ id: 3, bossSpawnId: 9, courtyard: box3(-20, 0, -22, -12, 6, -14) }], spawns: { player: { x: 50, y: 0, z: 50 }, playerYaw: 0, enemies: [{ id: 9 }] } } as unknown as Partial<Level>;
  const shrine = { checkpoints: [{ id: 1, name: 'A', shrine: true, pos: { x: -15, y: 0, z: 15 } }] } as unknown as Partial<Level>;
  const spawn = { spawns: { player: { x: 15, y: 0, z: 15 }, playerYaw: 0, enemies: [] } } as unknown as Partial<Level>;
  for (const [name, over, says] of [['a boss’s arena', arena, 'the arena of fort 3'], ['a shrine’s rest ground', shrine, "shrine 'A'"], ['the spawn', spawn, 'the spawn']] as const)
    it(`over ${name}, as a growth and as boxes`, () => {
      expect(only(base({ ...over, growths: [growth()] })).join()).toContain(says);
      expect(only(base({ ...over, zones: boxes([[-24, -24, 24, 24]]) })).join()).toContain(says);
    });
  it('a clearing over the shrine makes it good', () => expect(only(base({ ...shrine, growths: [growth({ clearings: [{ pos: { x: -15, y: 0, z: 15 }, radius: 3.5 }] })] }))).toEqual([]));
  it('boxes with a low top: 3 m, and 8 m over a floor that rises under it', () => {
    expect(only(base({ zones: boxes([[-20, -20, 20, 20]], 3) })).join()).toContain('its top is 3.0 m over the ground');
    expect(only(base({ zones: boxes([[-20, -20, 20, 20]], 8.5) }, (x) => Math.max(0, x / 10))).join()).toMatch(/its top is 6\.\d m over the ground/);
  });
  it('seams: rows of 4 m boxes, side by side (the fault itself)', () => {
    const rows = boxes(Array.from({ length: 10 }, (_, k) => [-20, -20 + 4 * k, 20, -16 + 4 * k] as [number, number, number, number]));
    const r = growthReport(base({ zones: rows }));
    expect(r.problems.join()).toContain('a seam');
    expect(r.shares[0].full).toBe(0);
  });
  it('a ribbon is a warning, not a fault; a sound wood has neither', () => {
    const r = growthReport(base({ growths: [growth({ bounds: [{ x: -40, z: 20 }, { x: 40, z: 20 }, { x: 40, z: 26 }, { x: -40, z: 26 }], trails: [], clearings: [] })] }));
    expect(r.problems).toEqual([]);
    expect(r.warnings.join()).toMatch(/growth 1: only \d+ % of its ground/);
    expect(growthReport(base({ growths: [growth()] })).warnings).toEqual([]);
  });
  it('seams: two large boxes that only touch', () => expect(only(base({ zones: boxes([[-20, -20, 0, 20], [0, -20, 20, 20]]) })).join()).toContain('a seam'));
});
