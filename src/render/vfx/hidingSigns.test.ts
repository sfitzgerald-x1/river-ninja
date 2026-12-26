import * as T from 'three';
import { expect, it } from 'vitest';
import { OffscreenTells } from './offscreen';
import type { CharacterView, GameEvents } from '../../core/contract';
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

it.each(['wood', 'bamboo', 'sand', 'ice', 'bridge', 'wall'] as const)('%s builds and fades without permanent marks', (kind) => {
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

it('drops stone at the coping without a premature landing puff at takeoff', () => {
  const h = new HidingSigns();
  h.push({ ...sign, sign: 'wall', count: 4, at: { x: 70, y: 95.4, z: 897.3 }, exit: { x: 70, y: 80, z: 891.5 } }, 0);
  const points: T.Vector3[] = [];
  const batch = {
    add(m: T.Matrix4) {
      points.push(new T.Vector3().setFromMatrixPosition(m));
    },
  } as unknown as Batch;
  h.draw(2, camera, batch, batch);
  expect(points.every((p) => p.y > 88 && p.z < 897.3)).toBe(true);
  expect(points.some((p) => p.x < 69)).toBe(true);
  expect(points.some((p) => p.x > 71)).toBe(true);
  points.length = 0;
  for (const t of [3, 3.1, 3.45]) h.draw(t, camera, batch, batch);
  expect(points.length).toBeGreaterThan(0);
  expect(points.every((p) => p.y > 88)).toBe(true);
});

it('keeps unknown signs off the ground even during the final swish', () => {
  const h = new HidingSigns();
  h.push({ ...sign, sign: 'future' as GameEvents['hidingSign']['sign'] }, 0);
  expect(frame(h, 2.9)).toEqual({ tiles: [], floor: [], peak: 0 });
  expect(h.active).toBe(true);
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

it.each(['wood', 'wall'] as const)('%s reveals one pair at a time, never through stone or beyond emergence', (kind) => {
  const h = new HidingSigns();
  h.push({ ...sign, sign: kind, count: 4, exit: { x: 0, y: -15, z: -9 } }, 0);
  const noop = () => {};
  let eyes = 0;
  const centres: number[] = [];
  const ctx = {
    save: noop,
    restore: noop,
    translate: (x: number) => centres.push(x),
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
    centres.length = 0;
    h.eyes(ctx, 1280, 720, camera, time, () => clear);
    return eyes;
  };
  expect(count(0.12)).toBe(2);
  expect(count(1)).toBe(8);
  if (kind === 'wall') {
    expect(centres).toHaveLength(4); // no flock
    expect(Math.abs(centres[1] - centres[0])).toBeCloseTo(39);
  }
  expect(count(1, false)).toBe(0);
  expect(count(3)).toBe(0);
});

it.each(['wood', 'bridge', 'wall', 'future'] as const)('%s blinks off camera, yielding to attacks and touch buttons', (kind) => {
  const h = new HidingSigns(),
    tells = new OffscreenTells();
  const player = { pos: { x: 0, y: 0, z: -6 } } as CharacterView;
  const draws: number[][] = [],
    lids: number[] = [];
  const noop = () => {};
  const ctx = {
    save: noop,
    restore: noop,
    scale: noop,
    translate: (x: number, y: number) => draws.push([x, y]),
    beginPath: noop,
    moveTo: noop,
    lineTo: (_: number, y: number) => lids.push(y),
    quadraticCurveTo: noop,
    fill: noop,
  } as unknown as CanvasRenderingContext2D;
  h.push(sign, 0);
  const draw = (t: number) => h.edge(ctx, 844, 390, camera, t, tells, player);
  draw(1);
  expect(draws).toHaveLength(0);
  h.push({ ...sign, sign: kind as GameEvents['hidingSign']['sign'], hideId: 'behind', at: { x: 10, y: 0, z: 10 } }, 0);
  draw(0);
  draw(1);
  expect(draws).toHaveLength(1);
  expect(lids).toEqual([-3.4, -3.4]);
  const [x, y] = draws[0];
  tells.shown = 1;
  Object.assign(tells.marks[0], { x, y, reach: 35 });
  draw(1.22);
  expect(Math.hypot(draws[1][0] - x, draws[1][1] - y)).toBeGreaterThan(53);
  expect(lids.slice(2).every((v) => v === 0)).toBe(true);
  tells.readButtons = (out) => {
    out.set([0, 0, 844, 390]);
    return 1;
  };
  tells.draw(ctx, 844, 390, 1.5, camera, player, 0.5);
  draw(1.5);
  expect(draws).toHaveLength(2);
  tells.readButtons = () => 0;
  tells.draw(ctx, 844, 390, 3, camera, player, 0.5);
  draw(3);
  expect(draws).toHaveLength(2);
});
