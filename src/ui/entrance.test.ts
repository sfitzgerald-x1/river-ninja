import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { nameRows } from './entranceBrush';
import { entrance } from './entrance';

function frame(progress: number, touch = false, skippable = false, skipHint?: string) {
  const fillText = vi.fn();
  const c = new Proxy({ fillText, globalAlpha: 1 }, {
    get(target, key) { return Reflect.get(target, key) ?? (() => {}); },
  }) as unknown as CanvasRenderingContext2D;
  entrance(c, 390, 844, { progress, skippable, skipHint }, touch);
  return fillText.mock.calls.map((a) => a[0]);
}

it('without a title draws nothing on first viewing or at the ends of the return', () => {
  expect(frame(0.5, false, false)).toEqual([]);
  for (const t of [0, 0.97, 1]) expect(frame(t, true, true)).toEqual([]);
});

it('shows the quiet skip cue matching device and shell binding when skippable', () => {
  expect(frame(0.6, false, true)).toEqual(['Space to skip']);
  expect(frame(0.6, true, true)).toEqual(['Tap to skip']);
  expect(frame(0.6, true, true, 'Continue')).toEqual(['Continue']);
});

// The letterer paints the current name into a private, reusable canvas.
beforeAll(() => {
  const pen = new Proxy({}, { get: () => () => {} });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => pen }) });
});
afterAll(() => { vi.unstubAllGlobals(); });

type View = Parameters<typeof entrance>[3];
const title = { name: 'THE BLOSSOM BUTCHER', line: 'Warden of the Spring Garden', season: 1 } as const;

function shot(progress: number, options: Partial<View> = {}, width = 1280, height = 720) {
  const calls = {
    save: vi.fn(), restore: vi.fn(), fillText: vi.fn(), drawImage: vi.fn(), clip: vi.fn(), translate: vi.fn(), scale: vi.fn(),
    createRadialGradient: () => ({ addColorStop() {} }), globalAlpha: 1,
  };
  const ctx = new Proxy(calls, { get: (o, k) => Reflect.get(o, k) ?? (() => {}) });
  entrance(ctx as unknown as CanvasRenderingContext2D, width, height, { title, progress, skippable: false, ...options }, true);
  expect(calls.save.mock.calls.length).toEqual(calls.restore.mock.calls.length);
  return calls;
}

it('writes on first viewing, holds at full width, dries before handback and leaves no state behind', () => {
  expect(shot(0).save).not.toHaveBeenCalled();
  expect(shot(0.05).clip).toHaveBeenCalled();
  for (const t of [0.1, 0.5, 0.72]) {
    const c = shot(t);
    expect(c.clip).not.toHaveBeenCalled();
    expect(c.fillText.mock.calls.map(([text]) => text)).toContain(title.line);
  }
  expect(shot(0.81).clip).toHaveBeenCalled();
  for (const t of [0.86, 0.99, 1]) expect(shot(t).save).not.toHaveBeenCalled();
  expect(shot(0.5, { title: undefined }).save).not.toHaveBeenCalled();
});

it('keeps the repeat cue independent of the title, season and second line', () => {
  const repeat = { skippable: true, skipHint: 'Tap: skip' };
  const text = shot(0.5, repeat).fillText.mock.calls.map(([s]) => s);
  expect(text.slice(-2)).toEqual([title.line, 'Tap: skip']);
  const cue = shot(0.9, repeat, 568, 320).fillText.mock.calls;
  expect(cue.map(([s]) => s)).toEqual(['Tap: skip']);
  expect(cue).toEqual(shot(0.9, { ...repeat, title: undefined }, 568, 320).fillText.mock.calls);
  const nameOnly = shot(0.5, { title: { name: 'Another keeper' } });
  expect(nameOnly.drawImage).toHaveBeenCalledOnce();
  expect(nameOnly.fillText).not.toHaveBeenCalled();
});

it('gives each garden name its chosen break and reuses the lettering during a shot', () => {
  for (const rows of [['THE BLOSSOM', 'BUTCHER'], ['THE LORD', 'OF THE TOWER'],
    ['THE LADY', 'OF LEAVES'], ['THE SNOWBOUND', 'BLADES']]) {
    const name = rows.join(' ');
    expect(nameRows(name)).toEqual(rows);
    const image = (t: number) => shot(t, { title: { name } }).drawImage.mock.calls[0][0];
    expect(image(0.2)).toBe(image(0.6));
  }
});

it('keeps the card off the approach shot without retiming the skip cue', () => {
  const window = { title: { ...title, from: 0.25, to: 0.75 }, skippable: true };
  for (const t of [0.2, 0.25, 0.70, 0.75, 0.8]) {
    const c = shot(t, window);
    expect(c.drawImage).not.toHaveBeenCalled();
    expect(c.fillText.mock.calls[0][0]).toBe('Tap to skip');
  }
  expect(shot(0.28, window).clip).toHaveBeenCalledOnce();
  expect(shot(0.4, window).drawImage).toHaveBeenCalledOnce();
  expect(shot(0.4, { title: { ...title, from: 0.4, to: 0.4 } }).save).not.toHaveBeenCalled();
});

it('moves the seasonal marks on the shot clock only, not on repeated draws', () => {
  for (const season of [1, 2, 3, 4] as const) {
    const at = (t: number) => shot(t, { title: { ...title, season } }).translate.mock.calls;
    expect(at(0.55)).not.toEqual(at(0.30));
    expect(at(0.55)).toEqual(at(0.55));
  }
});

it('fits 24 letters left of the leaping keeper on phones, desktop and ultrawide', () => {
  for (const [width, height] of [[390, 844], [568, 320], [844, 390], [1280, 720], [3440, 1440]]) {
    const c = shot(0.6, { title: { name: 'W'.repeat(24) } }, width, height);
    const [x, y] = c.translate.mock.calls[0];
    const [sx, sy] = c.scale.mock.calls[0];
    expect(x + 708 * sx).toBeLessThan(width * 0.4);
    expect(y + 360 * sy).toBeLessThan(height * 0.38);
  }
});
