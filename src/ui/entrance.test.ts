import { expect, it, vi } from 'vitest';
import { entrance } from './entrance';

function frame(progress: number, touch = false, skippable = false, skipHint?: string) {
  const fillText = vi.fn();
  const c = new Proxy({ fillText, globalAlpha: 1 }, {
    get(target, key) { return Reflect.get(target, key) ?? (() => {}); },
  }) as unknown as CanvasRenderingContext2D;
  entrance(c, 390, 844, { progress, skippable, skipHint }, touch);
  return fillText.mock.calls.map((a) => a[0]);
}

it('draws nothing on the first viewing or at the very start/end of the return', () => {
  expect(frame(0.5, false, false)).toEqual([]);
  for (const t of [0, 0.97, 1]) expect(frame(t, true, true)).toEqual([]);
});

it('shows the quiet skip cue matching device and shell binding when skippable', () => {
  expect(frame(0.6, false, true)).toEqual(['Space to skip']);
  expect(frame(0.6, true, true)).toEqual(['Tap to skip']);
  expect(frame(0.6, true, true, 'Continue')).toEqual(['Continue']);
});
