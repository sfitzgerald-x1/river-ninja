import type { HudView } from '../../core/contract';
import type { Input } from '../../core/input';
import { buttons, Gestures, RADIUS, type Button } from './gestures';
import { ring, seal } from './ink';
import './touch.css';

export interface TouchControls {
  readonly active: boolean;
  /** Call alongside HUD updates. Unchanged frames do no DOM work. */
  update(hud: Pick<HudView, 'prompt' | 'lockOn' | 'paused' | 'dead'>): void;
  dispose(): void;
}

const labels: Record<Button, string> = {
  jump: 'Jump', dodge: 'Dodge', throw: 'Throw shuriken', sneak: 'Sneak', lock: 'Lock on', interact: 'Interact',
};

/** Attach to the full-screen game canvas, leaving menus, mouse and keyboard alone. */
export function createTouchControls(input: Input, canvas: HTMLCanvasElement, opts: { sensitivity?: number } = {}): TouchControls {
  const events = new AbortController();
  const { signal } = events;
  const gestures = new Gestures(input, opts.sensitivity ?? 2);
  const layer = document.createElement('div');
  layer.className = 'rn-touch';
  layer.innerHTML = `<div class="stick"><svg viewBox="0 0 64 64">${ring}</svg><div class="knob"></div></div>
    <div class="cluster">${buttons.map((b, i) =>
      `<button type="button" tabindex="-1" data-action="${b}" aria-label="${labels[b]}">${seal(b, i * 109)}</button>`
    ).join('')}</div>`;
  const stick = layer.querySelector<HTMLElement>('.stick')!;
  const knob = layer.querySelector<HTMLElement>('.knob')!;
  stick.style.width = stick.style.height = `${RADIUS * 2}px`;
  const keys = {} as Record<Button, HTMLButtonElement>;
  for (const b of buttons) keys[b] = layer.querySelector(`[data-action="${b}"]`)!;
  keys.interact.hidden = true;
  keys.sneak.setAttribute('aria-pressed', 'false');
  keys.lock.setAttribute('aria-pressed', 'false');
  const coarse = matchMedia('(pointer: coarse)');
  let active = coarse.matches, disabled = false, locked = false, prompt: string | null = null;
  layer.hidden = !active;
  document.body.appendChild(layer);

  function activate() {
    if (active) return;
    active = true;
    layer.hidden = disabled;
  }
  coarse.addEventListener('change', () => { if (coarse.matches) activate(); }, { signal });

  function paintStick() {
    const s = gestures.stick;
    stick.classList.toggle('sprint', !!gestures.down.sprint);
    knob.style.transform = `translate(${s.dx}px, ${s.dy}px)`;
  }
  function paint() {
    const s = gestures.stick, down = gestures.down;
    stick.classList.toggle('live', s.id !== null);
    if (s.id !== null) {
      stick.style.transform = `translate(${s.x - RADIUS}px, ${s.y - RADIUS}px)`;
      paintStick();
    }
    for (const b of buttons) keys[b].classList.toggle('held', !!down[b]);
    keys.sneak.setAttribute('aria-pressed', String(!!down.sneak));
  }
  function reset() {
    gestures.reset();
    paint();
  }
  function handle(e: TouchEvent) {
    // Suppress compatibility mouse clicks (including pointer lock), double-tap,
    // pinch and scroll even when one finger starts on a button and one on canvas.
    if (e.cancelable) e.preventDefault();
    if (e.type === 'touchstart') activate();
    if (disabled) return;
    const changed = e.changedTouches;
    // Real releases are already absent from touches. Deliver them first so taps still fire.
    if (e.type === 'touchend' || e.type === 'touchcancel') {
      for (let i = 0; i < changed.length; i++) {
        const t = changed[i];
        gestures.end(t.identifier, t.clientX, t.clientY, e.type === 'touchcancel');
      }
      gestures.reconcile(e.touches);
      paint();
      return;
    }
    // touches spans both canvas and buttons; targetTouches would drop the other thumb.
    const recovered = gestures.reconcile(e.touches, e.type === 'touchstart' ? changed : undefined);
    for (let i = 0; i < changed.length; i++) {
      const t = changed[i];
      const id = t.identifier, x = t.clientX, y = t.clientY;
      if (e.type === 'touchstart') {
        const target = t.target as HTMLElement;
        const button = target.closest<HTMLButtonElement>('button[data-action]');
        if (target !== canvas && !layer.contains(button)) continue;
        const role = button?.dataset.action as Button | undefined;
        gestures.start(id, x, y, role ?? (x < window.innerWidth / 2 ? 'stick' : 'look'));
      } else {
        gestures.drag(id, x, y, e.timeStamp);
        if (!recovered && id === gestures.stick.id) paintStick();
      }
    }
    if (recovered || e.type === 'touchstart') paint();
  }
  const prevent = (e: Event) => { if (e.cancelable) e.preventDefault(); };
  const surfaces: HTMLElement[] = [canvas, layer];
  for (const el of surfaces) {
    for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const) {
      el.addEventListener(type, handle, { passive: false, signal });
    }
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
      el.addEventListener(type, prevent, { passive: false, signal });
    }
  }
  layer.addEventListener('contextmenu', prevent, { signal });
  // Rotation can invalidate every contact position without firing touchcancel.
  matchMedia('(orientation: portrait)').addEventListener('change', reset, { signal });
  window.addEventListener('blur', reset, { signal });
  window.addEventListener('pagehide', reset, { signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) reset(); }, { signal });

  return {
    get active() { return active; },
    update(hud) {
      const hide = hud.paused || hud.dead;
      if (disabled !== hide) {
        disabled = hide;
        if (hide) reset();
        layer.hidden = !active || hide;
      }
      if (prompt !== hud.prompt) {
        prompt = hud.prompt;
        keys.interact.hidden = !prompt;
        if (prompt) keys.interact.setAttribute('aria-label', prompt);
      }
      if (locked !== !!hud.lockOn) {
        locked = !!hud.lockOn;
        keys.lock.setAttribute('aria-pressed', String(locked));
      }
    },
    dispose() {
      events.abort();
      gestures.reset();
      layer.remove();
      active = false;
    },
  };
}
