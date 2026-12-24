// The pause sheet's sound control: when it shows, and that it and the sound settings always say the same.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSettings } from '../audio/settings';
import mainText from './main.ts?raw';
import { pauseMenu } from './menuWiring';

interface Key { code: string; repeat: boolean; stopPropagation(): void }

/** As much of an element as the pause menu touches. */
class El {
  className = '';
  type = '';
  value = '';
  textContent = '';
  innerHTML = '';
  href = '';
  disabled = false;
  readonly attrs: Record<string, string> = {};
  readonly children: El[] = [];
  readonly props: Record<string, string> = {};
  readonly style = { setProperty: (name: string, value: string) => void (this.props[name] = value) };
  readonly classes = new Set<string>();
  readonly classList = {
    toggle: (name: string, on: boolean) => void (on ? this.classes.add(name) : this.classes.delete(name)),
    contains: (name: string) => this.classes.has(name),
  };
  /** How often `hidden` was written. */
  hiddenWrites = 0;
  private isHidden = false;
  private readonly on: Record<string, ((e: unknown) => void)[]> = {};
  get hidden() { return this.isHidden; }
  set hidden(v: boolean) { this.isHidden = v; this.hiddenWrites++; }
  setAttribute(name: string, value: string) { this.attrs[name] = value; }
  addEventListener(type: string, fn: (e: unknown) => void) { (this.on[type] ??= []).push(fn); }
  appendChild(el: El) { this.children.push(el); return el; }
  append(...els: (El | string)[]) { for (const el of els) if (typeof el !== 'string') this.children.push(el); }
  querySelector() { return new El(); }
  focus() {}
  fire(type: string, e: unknown = {}) { for (const fn of this.on[type] ?? []) fn(e); }
}

let body: El;
beforeEach(() => {
  body = new El();
  vi.stubGlobal('document', { body, defaultView: null, createElement: () => new El() });
  vi.stubGlobal('location', { href: 'http://localhost/game.html' });
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
});
afterEach(() => vi.unstubAllGlobals());

const find = (name: string) => body.children.find((el) => el.className === name);

function open(before?: (s: ReturnType<typeof createSettings>) => void) {
  const sound = createSettings();
  before?.(sound);
  const menu = pauseMenu({ newRun: () => undefined, sound });
  const pill = find('rn-sound')!;
  const [mute, slider] = pill.children;
  return {
    sound, menu, pill, mute, slider,
    drag(value: string) { slider.value = value; slider.fire('input'); },
    /** What the control says, all of it. */
    says: () => ({
      muted: pill.classes.has('muted'), pressed: mute.attrs['aria-pressed'], label: mute.attrs['aria-label'],
      value: slider.value, fill: slider.props['--fill'],
    }),
  };
}
const frame = (menu: ReturnType<typeof pauseMenu>, paused: boolean, runEnded = false) =>
  menu.frame({ cue: false, paused, runEnded, canStartNew: false, touch: false, width: 1280, height: 720, secrets: undefined });

describe('the pause sheet’s sound control', () => {
  it('shows only on the pause sheet of a live run, and is written only when that changes', () => {
    const { menu, pill } = open();
    expect(pill.hidden, 'before the first frame').toBe(true);
    const built = pill.hiddenWrites;
    frame(menu, false);
    expect([pill.hidden, pill.hiddenWrites - built], 'live').toEqual([true, 0]);
    frame(menu, true);
    frame(menu, true);
    expect([pill.hidden, pill.hiddenWrites - built], 'paused').toEqual([false, 1]);
    frame(menu, true, true);
    expect(pill.hidden, 'paused, the run over').toBe(true);
    frame(menu, false, true);
    expect([pill.hidden, pill.hiddenWrites - built], 'the run over').toEqual([true, 2]);
  });

  it('starts out saying what the settings say', () => {
    const { pill, mute, slider, says } = open();
    expect(says()).toEqual({ muted: false, pressed: 'false', label: 'Mute sound', value: '70', fill: '70%' });
    expect([pill.attrs.role, pill.attrs['aria-label'], mute.type, slider.type, slider.attrs['aria-label']])
      .toEqual(['group', 'Sound', 'button', 'range', 'Volume']);
  });

  it('starts out muted, at the kept volume', () => {
    const { says } = open((s) => { s.muted = true; s.volume = 0.256; });
    expect(says()).toEqual({ muted: true, pressed: 'true', label: 'Unmute sound', value: '26', fill: '26%' });
  });

  it('the button mutes and unmutes, and leaves the volume alone', () => {
    const { sound, mute, says } = open();
    mute.fire('click');
    expect([sound.muted, sound.volume]).toEqual([true, 0.7]);
    expect(says()).toEqual({ muted: true, pressed: 'true', label: 'Unmute sound', value: '70', fill: '70%' });
    mute.fire('click');
    expect(sound.muted).toBe(false);
    expect(says()).toEqual({ muted: false, pressed: 'false', label: 'Mute sound', value: '70', fill: '70%' });
  });

  it('the slider sets the volume, 0 to 1', () => {
    const { sound, drag, says } = open();
    for (const [value, volume] of [['35', 0.35], ['100', 1], ['0', 0]] as const) {
      drag(value);
      expect(sound.volume).toBe(volume);
      expect(says()).toMatchObject({ value, fill: `${value}%`, muted: false });
    }
  });

  it('turning it up while muted unmutes; down to nothing does not', () => {
    const { sound, drag, says } = open((s) => { s.muted = true; });
    drag('0');
    expect([sound.volume, sound.muted]).toEqual([0, true]);
    drag('40');
    expect([sound.volume, sound.muted]).toEqual([0.4, false]);
    expect(says()).toEqual({ muted: false, pressed: 'false', label: 'Mute sound', value: '40', fill: '40%' });
  });

  it('follows a change made elsewhere', () => {
    const { sound, says } = open();
    sound.volume = 0.2;
    sound.muted = true;
    expect(says()).toEqual({ muted: true, pressed: 'true', label: 'Unmute sound', value: '20', fill: '20%' });
  });

  it('keeps its own keys from the game, which would cancel them; the menu’s keys and a key already down pass', () => {
    const { pill } = open();
    const passes = (type: string, code: string, repeat = false) => {
      const e: Key = { code, repeat, stopPropagation: vi.fn() };
      pill.fire(type, e);
      return vi.mocked(e.stopPropagation).mock.calls.length === 0;
    };
    for (const code of ['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) {
      expect([passes('keydown', code), passes('keyup', code)], code).toEqual([false, false]);
    }
    for (const code of ['Escape', 'Tab', 'KeyP', 'KeyW']) expect(passes('keydown', code), code).toBe(true);
    expect(passes('keyup', 'Space'), 'pressed in the game, let go here').toBe(true);
  });

  it('stands after More games and the live count, before the menu cue', () => {
    open();
    const order = body.children.map((el) => el.className);
    expect(order.slice(order.indexOf('rn-moregames'))).toEqual(['rn-moregames', 'rn-ascending', 'rn-sound', 'rn-menucue']);
  });

  it('without sound there is no control, and the rest works', () => {
    const menu = pauseMenu({ newRun: () => undefined });
    expect(find('rn-sound')).toBeUndefined();
    frame(menu, true);
    expect(find('rn-moregames')!.hidden).toBe(false);
  });

  it('the game hands it the sound’s settings (main.ts, by its text)', () => {
    expect(mainText).toMatch(/pauseMenu\(\{[\s\S]*?\n {2}sound: sound\.settings,\n\}\);/);
  });
});
