import { afterEach, expect, it, vi } from 'vitest';
import { touchDisplay } from './fullscreen';
import type { TouchHud } from './hints';
import type { CharacterView } from '../../core/contract';

const hud: TouchHud = { dead: false, paused: false, lockOn: null, boss: null, prompt: null, charge: 0, shuriken: 5 };

function fixture(mode: 'standard' | 'webkit' | 'ios' = 'standard') {
  const canvas = new EventTarget() as HTMLCanvasElement;
  const button = Object.assign(new EventTarget(), {
    remove: vi.fn(), classList: { toggle: vi.fn() }, setAttribute: vi.fn(), querySelector: () => button,
  });
  const layer = Object.assign(new EventTarget(), { after: vi.fn(), hidden: false });
  const request = vi.fn(async () => {}), exit = vi.fn(async () => {});
  const root = mode === 'standard' ? { requestFullscreen: request } : mode === 'webkit' ? { webkitRequestFullscreen: request } : {};
  const doc = Object.assign(new EventTarget(), {
    documentElement: root, createElement: () => button, fullscreenElement: null as object | null,
    webkitFullscreenElement: null as object | null, exitFullscreen: exit, webkitExitFullscreen: exit,
  });
  const lock = vi.fn(async () => { throw Error('Rotation is disabled'); });
  const resize = vi.fn();
  const storage = { getItem: vi.fn(), setItem: vi.fn() };
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout }));
  window.addEventListener('resize', resize);
  vi.stubGlobal('document', doc);
  vi.stubGlobal('navigator', { userAgent: mode === 'ios' ? 'iPhone' : 'Android' });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('screen', { orientation: { lock } });
  vi.stubGlobal('localStorage', storage);
  const events = new AbortController();
  const mount = (entering?: () => boolean) => touchDisplay(canvas, layer as unknown as HTMLElement, events.signal, entering);
  const tap = () => canvas.dispatchEvent(new Event('touchend'));
  const click = (pointerType = 'touch') => {
    button.dispatchEvent(Object.assign(new Event('pointerup'), { pointerType }));
    button.dispatchEvent(Object.assign(new Event('click'), { pointerType }));
  };
  return { mount, tap, click, button, canvas, layer, doc, root, events, request, exit, resize, lock, storage };
}

afterEach(() => { vi.unstubAllGlobals(); });

it('requests on the first canvas release only and honors browser back until a manual re-entry', () => {
  const f = fixture(); f.mount();
  f.canvas.dispatchEvent(new Event('click'));
  f.canvas.dispatchEvent(new Event('touchstart'));
  expect(f.request).not.toHaveBeenCalled();
  f.tap(); f.tap();
  expect(f.request).toHaveBeenCalledExactlyOnceWith({ navigationUI: 'hide' });
  f.doc.fullscreenElement = f.root;
  f.doc.dispatchEvent(new Event('fullscreenchange'));
  expect(f.lock).toHaveBeenCalledExactlyOnceWith('landscape');
  expect(f.button.setAttribute).toHaveBeenLastCalledWith('aria-label', 'Exit fullscreen');
  f.doc.fullscreenElement = null;
  f.doc.dispatchEvent(new Event('fullscreenchange'));
  expect(f.resize).toHaveBeenCalledTimes(2);
  f.tap(); expect(f.request).toHaveBeenCalledTimes(1);
  f.click(); expect(f.request).toHaveBeenCalledTimes(2);
  f.events.abort(); f.click(); f.tap();
  expect(f.request).toHaveBeenCalledTimes(2);
  expect(f.button.remove).toHaveBeenCalledOnce();
});

it('ignores mouse clicks on the toggle without consuming the first canvas touch', () => {
  const f = fixture(); f.mount();
  f.click('mouse');
  expect(f.request).not.toHaveBeenCalled();
  f.tap(); f.tap();
  expect(f.request).toHaveBeenCalledExactlyOnceWith({ navigationUI: 'hide' });
  f.doc.fullscreenElement = f.root;
  f.click('mouse');
  expect(f.exit).not.toHaveBeenCalled();
  f.click(); expect(f.exit).toHaveBeenCalledOnce();
});

it('does not enter fullscreen when a skip finger lifts after the controls return', () => {
  const f = fixture(); let entrance = true; f.mount(() => entrance);
  f.layer.hidden = true;
  f.canvas.dispatchEvent(new Event('touchstart'));
  f.layer.hidden = entrance = false;
  f.tap(); expect(f.request).not.toHaveBeenCalled();
  f.click(); expect(f.request).toHaveBeenCalledOnce();
});

it('does not resize on a second finger skipping while the first is steering', () => {
  const f = fixture(); let entrance = false; f.mount(() => entrance);
  f.canvas.dispatchEvent(new Event('touchstart'));
  entrance = f.layer.hidden = true;
  f.canvas.dispatchEvent(new Event('touchstart'));
  entrance = f.layer.hidden = false;
  f.tap(); f.tap(); expect(f.request).not.toHaveBeenCalled();
  f.click(); expect(f.request).toHaveBeenCalledOnce();
});

it('without an entrance, a finger put down while the controls are hidden still enters fullscreen once they are back', () => {
  const f = fixture(); f.mount();
  f.layer.hidden = true;
  f.canvas.dispatchEvent(new Event('touchstart'));
  f.layer.hidden = false;
  f.tap(); expect(f.request).toHaveBeenCalledOnce();
});

it('does not spam requests after denial; a button press can retry', () => {
  const f = fixture(); f.mount();
  f.request.mockRejectedValueOnce(Error('Denied'));
  f.tap(); f.tap(); expect(f.request).toHaveBeenCalledOnce();
  f.click(); expect(f.request).toHaveBeenCalledTimes(2);
  expect(f.lock).not.toHaveBeenCalled();
});

it('supports prefixed entry and exit, including a button-first session', () => {
  const f = fixture('webkit'); f.mount(); f.click();
  f.doc.webkitFullscreenElement = f.root;
  f.doc.dispatchEvent(new Event('webkitfullscreenchange'));
  f.click(); expect(f.exit).toHaveBeenCalledOnce();
  f.doc.webkitFullscreenElement = null;
  f.doc.dispatchEvent(new Event('webkitfullscreenchange'));
  f.tap(); expect(f.request).toHaveBeenCalledOnce();
  expect(f.resize).toHaveBeenCalledTimes(2);
});

it('defers the home-screen tip through combat, dismisses it once and remembers it across loads', () => {
  const f = fixture('ios'); const update = f.mount()!;
  update(hud); expect(f.layer.after).not.toHaveBeenCalled();
  f.canvas.dispatchEvent(new Event('touchstart'));
  update(hud, [{ kind: 'ninja', hp: 2, awareness: 'alert' } as CharacterView]);
  update({ ...hud, boss: { name: 'Boss', hp: 1, maxHp: 1 } });
  expect(f.storage.setItem).not.toHaveBeenCalled();
  update(hud); expect(f.layer.after).toHaveBeenCalledOnce();
  expect(f.storage.setItem).toHaveBeenCalledOnce();
  f.click(); expect(f.button.remove).toHaveBeenCalledOnce();
  f.layer.dispatchEvent(new Event('touchstart')); update(hud);
  expect(f.layer.after).toHaveBeenCalledOnce();
  f.storage.getItem.mockReturnValue('1'); expect(f.mount()).toBeUndefined();
});

it('dismisses the iPad tip on a threat even if storage is blocked', () => {
  const f = fixture('ios');
  vi.stubGlobal('navigator', { platform: 'MacIntel', userAgent: 'Macintosh', maxTouchPoints: 5 });
  vi.stubGlobal('localStorage', undefined);
  const update = f.mount()!;
  f.layer.dispatchEvent(new Event('touchstart')); update(hud);
  expect(f.layer.after).toHaveBeenCalledOnce();
  update({ ...hud, affordances: ['cutArrow'] });
  expect(f.button.remove).toHaveBeenCalledOnce();
});

it('suppresses both controls when already installed and shows no iOS advice on unsupported Android', () => {
  const f = fixture('ios');
  vi.stubGlobal('navigator', { userAgent: 'iPhone', standalone: true });
  expect(f.mount()).toBeUndefined();
  vi.stubGlobal('navigator', { userAgent: 'Android' });
  expect(f.mount()).toBeUndefined();
  const installed = fixture();
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  installed.mount(); installed.tap();
  expect(installed.layer.after).not.toHaveBeenCalled();
  expect(installed.request).not.toHaveBeenCalled();
});
