import * as T from 'three';
import { expect, it } from 'vitest';
import type { GameEvents } from '../../core/contract';
import { HidingSigns } from './hidingSigns';
import { Stamp, type Batch } from './ink';

const camera = new T.PerspectiveCamera(60, 16 / 9, 0.1, 100);
const sign: GameEvents['hidingSign'] = {
  hideId: 'summer-east',
  at: { x: 0, y: 0, z: -30 },
  exit: { x: 0, y: 0, z: -27 },
  sign: 'wood',
  count: 4,
  seconds: 3,
};
function frame(h: HidingSigns, t: number) {
  const tiles: number[] = [],
    floor: number[] = [],
    opacity: number[] = [];
  const batch = (target: number[]) =>
    ({
      add(m: T.Matrix4, _: T.Color, a: number, tile: number) {
        expect(m.elements.every(Number.isFinite)).toBe(true);
        if (a > 0) {
          target.push(tile);
          opacity.push(a);
        }
      },
    }) as unknown as Batch;
  h.draw(t, camera, batch(tiles), batch(floor));
  return { tiles, floor, peak: Math.max(0, ...opacity) };
}

it.each(['wood', 'bamboo', 'sand', 'ice'] as const)('%s builds, spills at the exit, and finishes without permanent marks', (kind) => {
  const h = new HidingSigns();
  h.push({ ...sign, sign: kind }, 3);
  expect(frame(h, 3).peak).toBe(0);
  const first = frame(h, 3.06),
    last = frame(h, 5.96);
  expect(first.peak).toBeGreaterThan(0);
  expect(last.peak).toBeGreaterThan(first.peak);
  expect(last.floor.length > 0).toBe(kind === 'ice');
  expect(frame(h, 6.2).peak).toBeGreaterThan(0);
  expect(frame(h, 6.5).peak).toBe(0);
  expect(h.active).toBe(false);
});

it('extends the existing wave without doubling the flock or replaying its onset', () => {
  const h = new HidingSigns();
  h.push(sign, 0);
  const before = frame(h, 2);
  h.push(sign, 2);
  expect(frame(h, 2)).toEqual(before);
  expect(frame(h, 4).peak).toBeGreaterThan(0);
  // A one-tick-late renewal still belongs to this gathering.
  h.push(sign, 5 + 1 / 60);
  expect(frame(h, 5 + 1 / 60).peak).toBeGreaterThan(0.8);
  h.clear();
  expect(frame(h, 4).tiles).toEqual([]);
});

it('raises a shadow and cap per buried fighter, independently for simultaneous sites', () => {
  const h = new HidingSigns();
  h.push({ ...sign, sign: 'sand', count: 3 }, 0);
  h.push({ ...sign, sign: 'sand', hideId: 'second', count: 1 }, 1);
  const caps = (t: number) => frame(h, t).tiles.filter((x) => x === Stamp.Orb).length;
  expect(caps(2)).toBe(8);
  expect(caps(3.6)).toBe(2);
});

it('reveals one pair at a time, never through distant stone or beyond emergence', () => {
  const h = new HidingSigns();
  h.push({ ...sign, count: 3 }, 0);
  const noop = () => {};
  let eyes = 0;
  const ctx = {
    save: noop,
    restore: noop,
    translate: noop,
    scale: noop,
    fillRect: noop,
    createRadialGradient: () => ({ addColorStop: noop }),
    beginPath: noop,
    moveTo: noop,
    quadraticCurveTo: noop,
    stroke: noop,
    fill: noop,
    // Only eye paths have a straight upper lid.
    lineTo: () => eyes++,
  } as unknown as CanvasRenderingContext2D;
  const count = (time: number, clear = true) => {
    eyes = 0;
    h.eyes(ctx, 1280, 720, camera, time, () => clear);
    return eyes;
  };
  expect(count(0.12)).toBe(2);
  expect(count(1)).toBe(6);
  expect(count(1, false)).toBe(0);
  expect(count(3)).toBe(0);
});

it('a quiet edge flock only for off-camera sites, until emergence', () => {
  const h = new HidingSigns();
  let draws = 0;
  const noop = () => {};
  const ctx = {
    save: noop,
    restore: noop,
    scale: noop,
    translate: () => draws++,
    beginPath: noop,
    moveTo: noop,
    lineTo: noop,
    stroke: noop,
  } as unknown as CanvasRenderingContext2D;
  h.push(sign, 0);
  h.edge(ctx, 844, 390, camera, 1);
  expect(draws).toBe(0);
  h.push({ ...sign, hideId: 'behind', at: { x: 0, y: 0, z: 10 } }, 0);
  h.edge(ctx, 844, 390, camera, 1);
  expect(draws).toBe(1);
  h.edge(ctx, 844, 390, camera, 3);
  expect(draws).toBe(1);
});
