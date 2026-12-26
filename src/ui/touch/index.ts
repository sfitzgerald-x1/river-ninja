import { ABILITY_ORDER, type AbilityView, type CharacterView } from '../../core/contract';
import { CombatHints, swordHint, type TouchHud } from './hints';
import { touchDisplay } from './fullscreen';
import { drinkButton } from './drink';
import { touchLayout } from './layout';
import { ringOffset, throwPips, unavailable } from './abilities';
import type { Input } from '../../core/input';
import { abilityButtons, buttons, Gestures, RADIUS, type Button } from './gestures';
import { ring, seal } from './ink';
import { earnedFrom, powers } from '../run';
import './touch.css';

export interface TouchControls {
  readonly active: boolean;
  /** Call alongside HUD updates. Unchanged frames do no DOM work. */
  update(hud: TouchHud, views?: readonly CharacterView[]): void;
  /** The `gateId` of the well whose button was tapped (0 is one), once per tap; else null. Call each fixed step; the game
   *  times and breaks off the draught. */
  takeDrinkTap(): number | null;
  dispose(): void;
}

const breath = "Dragon's Breath";
const labels: Record<Button, string> = {
  ability1: 'Berserk — invincible for 5 seconds', ability2: `${breath} — tap for a blast`,
  ability3: 'Phase — move to phase jump, stand still to vanish',
  jump: 'Jump', dodge: 'Dodge', throw: 'Throw shuriken', sneak: 'Sneak', lock: 'Lock on', heavy: swordHint,
};

// Quantize arcs to one percent. No fresh strings or DOM writes on unchanged frames.
const offsets = Array.from({ length: 101 }, (_, i) => String(i));

/** Attach to the full-screen game canvas, leaving menus, mouse and keyboard alone. */
/** The live layer and its ability buttons (for flashDenied); none while no touch layer exists. */
let deniedKeys: HTMLButtonElement[] | null = null;
let deniedLayer: HTMLElement | null = null;
/** A refused ability press (`abilityDenied`): a short "no" on that power's button (a shake, its ink washed grey, a red
 *  strike), 0.3 s. A repeat restarts it; a hidden or locked button, or a hidden layer, never shows it (the padlock
 *  says why). The class goes when its animation ends, or at once if the button locks or hides. */
export function flashDenied(index: number) {
  const key = deniedKeys?.[index];
  if (!key || key.hidden || deniedLayer?.hidden || key.classList.contains('locked')) return;
  key.classList.remove('denied');
  void key.offsetWidth; // restart the animation, not stack it
  key.classList.add('denied');
}

export function createTouchControls(input: Input, canvas: HTMLCanvasElement, opts: { sensitivity?: number } = {}): TouchControls {
  const events = new AbortController();
  const { signal } = events;
  const gestures = new Gestures(input, opts.sensitivity ?? 2);
  const layer = document.createElement('div');
  layer.className = 'rn-touch';
  layer.innerHTML = `<div class="stick"><svg viewBox="0 0 64 64">${ring}</svg><div class="knob"></div><span>Move</span></div>
    <div class="cluster">${buttons.map((b, i) =>
      `<button type="button" tabindex="-1" data-action="${b}" aria-label="${labels[b]}">${seal(b, i * 109)}</button>`
    ).join('')}<button type="button" tabindex="-1" data-action="drink" aria-label="Tap to drink">${seal('drink', buttons.length * 109)}</button></div>`;
  const stick = layer.querySelector<HTMLElement>('.stick')!;
  const knob = layer.querySelector<HTMLElement>('.knob')!;
  stick.style.width = stick.style.height = `${RADIUS * 2}px`;
  const keys = {} as Record<Button, HTMLButtonElement>;
  for (const b of buttons) keys[b] = layer.querySelector(`[data-action="${b}"]`)!;
  const hints = new CombatHints(keys.throw, keys.heavy);
  const myKeys = abilityButtons.map((b) => keys[b]);
  deniedKeys = myKeys; deniedLayer = layer;
  const clearDenied = () => { for (const k of myKeys) k.classList.remove('denied'); };
  for (const k of myKeys) k.addEventListener('animationend', (e) => { if (e.animationName === 'rn-denied') k.classList.remove('denied'); }, { signal });
  const whyTimers = new Map<HTMLElement, number>();
  const tellLocked = (button: HTMLElement) => {
    // All three locked seals share the space beside the first, never over another power.
    for (const key of myKeys) key.classList.remove('why-on');
    const left = keys.ability1.getBoundingClientRect().left;
    button.style.setProperty('--gap', `${button.getBoundingClientRect().left - left + 6}px`);
    button.style.setProperty('--room', `${Math.max(92, Math.min(210, left - 14))}px`);
    button.classList.add('why-on');
    clearTimeout(whyTimers.get(button));
    whyTimers.set(button, window.setTimeout(() => button.classList.remove('why-on'), 1500));
  };
  keys.sneak.setAttribute('aria-pressed', 'false');
  keys.lock.setAttribute('aria-pressed', 'false');
  const abilities = abilityButtons.map((action, i) => {
    const key = keys[action];
    key.hidden = true;
    key.classList.add('ability');
    const arc = key.querySelector('.progress')!;
    const pips = key.querySelectorAll('.pip');
    let shown = false, disabled = false, active = false, offset = -1, charges = -1, sealed = false;
    // A power not won yet still shows its button, greyed and padlocked; a tap says how to earn it.
    const id = ABILITY_ORDER[i];
    const why = document.createElement('span');
    why.className = 'why'; why.textContent = `Locked · ${earnedFrom[id]}`; key.append(why);
    const lockedLabel = `${id === 'fire' ? breath : powers[id][1]}, locked: ${earnedFrom[id]}`;
    return (views?: AbilityView[]) => {
      let ability: AbilityView | undefined;
      if (views) for (const v of views) if (v.id === id) ability = v;
      if (!ability?.unlocked) {
        if (shown) {
          gestures.cancelButton(action);
          key.classList.remove('held');
          shown = false;
        }
        const lock = !!ability; // no ability view at all: no button
        if (lock !== sealed || key.hidden === lock) {
          sealed = lock; key.hidden = !lock; key.classList.toggle('locked', lock); key.classList.remove('denied');
          if (lock) { key.setAttribute('aria-disabled', 'true'); key.setAttribute('aria-label', lockedLabel); disabled = true; charges = -1; }
        }
        return;
      }
      if (sealed) { sealed = false; key.classList.remove('locked', 'why-on'); key.setAttribute('aria-label', labels[action]); }
      if (!shown) { key.hidden = false; shown = true; }
      const busy = unavailable(ability);
      if (disabled !== busy) {
        disabled = busy;
        key.setAttribute('aria-disabled', String(busy));
      }
      const running = (ability.active ?? 0) > 0;
      if (active !== running) {
        active = running;
        key.classList.toggle('active', active);
      }
      const remaining = ability.charges ?? (busy ? 0 : pips.length);
      if (pips.length && charges !== remaining) {
        charges = remaining;
        pips.forEach((pip, j) => pip.classList.toggle('filled', j < charges));
        key.setAttribute('aria-label', `${labels[action]}, ${charges} remaining`);
      }
      const next = ringOffset(ability);
      if (offset !== next) {
        offset = next;
        arc.setAttribute('stroke-dashoffset', offsets[next]);
      }
    };
  });
  const drinkKey = layer.querySelector<HTMLButtonElement>('[data-action="drink"]')!;
  const drink = drinkButton(drinkKey);
  const coarse = matchMedia('(pointer: coarse)');
  let active = coarse.matches, disabled = false, ended = false, locked = false, pipThrow = false, pipFire = false;
  layer.hidden = !active;
  // A sibling of the combat controls: those disappear when paused, but Resume must stay live.
  const pause = document.createElement('button');
  pause.type = 'button'; pause.className = 'rn-touch-pause'; pause.dataset.action = 'pause';
  pause.tabIndex = -1; pause.hidden = true;
  const menuLabel = 'Menu (pause game)';
  pause.setAttribute('aria-label', menuLabel);
  pause.innerHTML = `<svg aria-hidden="true" viewBox="0 0 64 64">
    <circle cx="32" cy="32" r="28" fill="currentColor" fill-opacity=".8" stroke="#fff9e8" stroke-width="3"/>
    <g class="play">${ring}</g>
    <path class="bars" stroke="#fff9e8" stroke-width="5" stroke-linecap="round" d="M20 21H44M20 31H44M20 41H44"/>
    <path class="play" fill="#fff9e8" d="M23 16l25 16-25 16z"/>
  </svg><span>Menu</span>`;
  // A secondary finger must work while a thumb holds the stick. Suppress the compatibility click.
  pause.addEventListener('touchstart', e => {
    e.preventDefault(); gestures.pause();
  }, { signal, passive: false });
  pause.addEventListener('click', () => gestures.pause(), { signal });
  document.body.append(layer, pause);
  const mountLayout = () => touchLayout(gestures, keys.dodge, stick.querySelector('span')!, signal);
  let layout = active ? mountLayout() : undefined;
  let paused = false, entrance = false;
  const updateDisplay = coarse.matches ? touchDisplay(canvas, layer, signal, () => entrance) : undefined;

  function activate() {
    if (active) return;
    active = true;
    layout = mountLayout();
    layer.hidden = disabled || entrance;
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
    for (const b of buttons) keys[b].classList.toggle('held', b === 'heavy' ? gestures.swordHeld : !!down[b]);
    keys.sneak.setAttribute('aria-pressed', String(!!down.sneak));
  }
  const clearTouchSneak = () => {
    if (gestures.clearSneak()) paint();
  };
  input.onClearTouchSneak = clearTouchSneak;
  function reset() {
    gestures.reset();
    drink.reset();
    paint();
  }
  function handle(e: TouchEvent) {
    // Suppress compatibility mouse clicks (including pointer lock), double-tap,
    // pinch and scroll even when one finger starts on a button and one on canvas.
    if (e.cancelable) e.preventDefault();
    if (e.type === 'touchstart') activate();
    if (disabled && !ended) return;
    const changed = e.changedTouches;
    // Real releases are already absent from touches. Deliver them first so taps still fire.
    if (e.type === 'touchend' || e.type === 'touchcancel') {
      for (let i = 0; i < changed.length; i++) {
        const t = changed[i];
        const cancelled = e.type === 'touchcancel';
        gestures.end(t.identifier, t.clientX, t.clientY, cancelled, e.timeStamp);
        drink.end(t.identifier, cancelled);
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
        if (ended) {
          gestures.start(id, x, y, 'restart');
          continue;
        }
        // Window pointerdown already handles skip. Only the left thumb may own a new gesture.
        if (entrance) {
          if (t.target === canvas && x < window.innerWidth / 2) gestures.start(id, x, y, 'stick');
          continue;
        }
        const target = t.target as HTMLElement;
        const button = target.closest<HTMLButtonElement>('button[data-action]');
        if (target !== canvas && !layer.contains(button)) continue;
        // A power not won yet: say how to earn it (for a moment), and eat the tap.
        if (button?.classList.contains('locked')) { tellLocked(button); continue; }
        // Consume spent seals rather than letting the tap fall through as a sword swipe. A won power that is spent (no
        // charge, or cooling down) still takes the press as ITSELF, never melee: combat refuses it (abilityDenied), so
        // the dial and the button say "no" as the desktop key does.
        if (button?.hidden) continue;
        // The well's button counts on touch-down and owns no gesture: this finger never strikes, looks or steers.
        if (button === drinkKey) { drink.tap(id); continue; }
        if (button?.getAttribute('aria-disabled') === 'true' && !button.classList.contains('ability')) continue;
        const role = button?.dataset.action as Button | undefined;
        if (role === 'dodge' && layout?.switchAction()) continue;
        if (role === 'throw' || role === 'heavy') hints.used(role);
        gestures.start(id, x, y, role ?? (x < window.innerWidth / 2 ? 'stick' : 'look'), e.timeStamp);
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
    update(hud, views) {
      hud.touchControls = active;
      const finished = !!hud.run && hud.run.state !== 'running';
      const hide = hud.paused || hud.dead || finished;
      // The game handles pause while a run is live; input studies without a run do not.
      const hidePause = !active || !hud.run || hud.dead || finished;
      if (pause.hidden !== hidePause) pause.hidden = hidePause;
      const hideLayout = hidePause || !hud.paused;
      if (layout && layout.menu.hidden !== hideLayout) layout.menu.hidden = hideLayout;
      if (paused !== hud.paused) {
        paused = hud.paused;
        pause.classList.toggle('resume', paused);
        pause.setAttribute('aria-label', paused ? 'Resume' : menuLabel);
      }
      const entering = !!hud.bossEntrance && !finished;
      if (disabled !== hide || ended !== finished || entrance !== entering) {
        layer.classList.toggle('returning', entrance && !entering && !hide);
        if (disabled !== hide || ended !== finished) reset();
        disabled = hide;
        ended = finished;
        entrance = entering;
        gestures.setEntrance(entrance);
        paint();
        layer.hidden = !active || hide || entrance;
        if (layer.hidden) clearDenied();
      }
      updateDisplay?.(hud, views);
      drink.update(layer.hidden ? null : hud.keepers);
      if (layer.hidden) return;
      for (const update of abilities) update(hud.abilities);
      hints.update(hud, views);
      gestures.contextReady = hints.contextual;
      // A throw would land: the shuriken and Fire buttons carry a red pip, like the mark on the foe, each only while
      // that action is ready.
      const pips = throwPips(hud);
      if (pipThrow !== pips.shuriken) { pipThrow = pips.shuriken; keys.throw.classList.toggle('targeted', pipThrow); }
      if (pipFire !== pips.fire) { pipFire = pips.fire; keys.ability2.classList.toggle('targeted', pipFire); }
      if (locked !== !!hud.lockOn) {
        locked = !!hud.lockOn;
        keys.lock.setAttribute('aria-pressed', String(locked));
      }
    },
    takeDrinkTap: drink.takeDrinkTap,
    dispose() {
      if (deniedKeys === myKeys) { deniedKeys = null; deniedLayer = null; }
      if (input.onClearTouchSneak === clearTouchSneak) input.onClearTouchSneak = undefined;
      events.abort();
      gestures.reset();
      drink.reset();
      layer.remove(); pause.remove(); layout?.menu.remove();
      active = false;
    },
  };
}
