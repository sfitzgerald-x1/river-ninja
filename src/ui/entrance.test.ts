import { expect, it, vi } from 'vitest';
import { entrance } from './entrance';

function frame(progress: number, touch = false, skippable = false, skipHint?: string) {
  const fillText = vi.fn(), fill = vi.fn(), fillRect = vi.fn();
  const c = new Proxy({ fillText, fill, fillRect, globalAlpha: 1 }, {
    get(target, key) { return Reflect.get(target, key) ?? (() => {}); },
  }) as unknown as CanvasRenderingContext2D;
  entrance(c, 390, 844, { name: 'The Iron Berserker', subtitle: 'Keeper of the Garden', progress, skippable, skipHint }, touch);
  return { strokes: fill.mock.calls.length, stamps: fillRect.mock.calls.length, labels: fillText.mock.calls.map(a => a[0]) };
}

it('writes the name before stamping and leaves no ink on the return', () => {
  expect(frame(.18).strokes).toBeLessThan(frame(.55).strokes);
  expect(frame(.18).stamps).toBe(0);
  expect(frame(.55).stamps).toBe(1);
  expect(frame(.55).labels).toEqual(['Keeper of the Garden']);
  for (const t of [0,.97,1]) expect(frame(t,true,true)).toEqual({ strokes: 0, stamps: 0, labels: [] });
});

it('follows the actual device and shell binding only when skippable', () => {
  expect(frame(.6,false,true).labels).toContain('Space to skip');
  expect(frame(.6,true,true).labels).toContain('Tap to skip');
  expect(frame(.6,true,true,'Continue').labels).toContain('Continue');
});
