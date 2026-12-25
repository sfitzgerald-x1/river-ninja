import type { CharacterView } from '../../core/contract';
import { encounter, type TouchHud } from './hints';
import { ring } from './ink';

type WebKitDocument = Document & {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void;
};
type DisplayUpdate = (hud: TouchHud, views?: readonly CharacterView[]) => void;

/** Install only for a coarse primary pointer. A mouse click never opts the player in. `entering`: a boss entrance is on. */
export function touchDisplay(canvas: HTMLCanvasElement, layer: HTMLElement, signal: AbortSignal,
  entering: () => boolean = () => false): DisplayUpdate | undefined {
  const doc = document as WebKitDocument;
  const root = doc.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  const current = () => doc.fullscreenElement ?? doc.webkitFullscreenElement;
  if (!current() && ((navigator as Navigator & { standalone?: boolean }).standalone ||
      matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches)) return;

  const standard = typeof root.requestFullscreen === 'function' && doc.fullscreenEnabled !== false;
  if (!standard && !(root.webkitRequestFullscreen && doc.webkitFullscreenEnabled !== false)) {
    return homeScreenHint(canvas, layer, signal);
  }

  const button = doc.createElement('button');
  button.type = 'button'; button.tabIndex = -1; button.className = 'rn-touch-fullscreen';
  button.innerHTML = `<svg aria-hidden="true" viewBox="0 0 64 64">
    <circle cx="32" cy="32" r="28" fill="currentColor" fill-opacity=".8" stroke="#fff9e8" stroke-width="3"/>
    ${ring}
    <g fill="none" stroke="#fff9e8" stroke-width="5" stroke-linecap="square">
      <path class="expand" d="M18 26V18H26 M38 18H46V26 M46 38V46H38 M26 46H18V38"/>
      <path class="shrink" d="M17 26H26V17 M38 17V26H47 M47 38H38V47 M26 47V38H17"/>
    </g>
  </svg>`;
  const label = () => {
    button.classList.toggle('exit', !!current());
    button.setAttribute('aria-label', current() ? 'Exit fullscreen' : 'Enter fullscreen');
  };
  label();
  // Sibling like Pause: taps don't reach the combat gesture handler.
  layer.after(button);
  signal.addEventListener('abort', () => button.remove(), { once: true });

  async function enter() {
    if (current() || layer.hidden) return;
    try {
      if (standard) await root.requestFullscreen({ navigationUI: 'hide' });
      else await root.webkitRequestFullscreen!();
    } catch { /* Denied: keep playing inline. Only the button can retry. */ }
  }
  // Touch activation is granted on release, not touchstart. Our canvas suppresses synthetic clicks.
  if (!current()) {
    // A finger that skips a boss entrance may lift after the controls return. Don't resize the game on that release.
    // The first finger may already be steering. Watch every additional finger until first lift.
    const guard = () => {
      if (entering()) canvas.removeEventListener('touchend', enter);
    };
    canvas.addEventListener('touchstart', guard, { signal, passive: true });
    canvas.addEventListener('touchend', () => canvas.removeEventListener('touchstart', guard), { signal, once: true });
    canvas.addEventListener('touchend', enter, { signal, once: true, passive: true });
  }
  // A coarse-primary device can still have a mouse. Only a touch release consumes automatic entry.
  button.addEventListener('pointerup', async e => {
    if (e.pointerType !== 'touch') return;
    canvas.removeEventListener('touchend', enter);
    if (!current()) return enter();
    try {
      if (standard) await doc.exitFullscreen();
      else await doc.webkitExitFullscreen?.();
    } catch { /* Browser back may already have closed it. */ }
  }, { signal });

  doc.addEventListener(standard ? 'fullscreenchange' : 'webkitfullscreenchange', async () => {
    canvas.removeEventListener('touchend', enter);
    label();
    // createStage's resize listener updates the renderer, overlay, camera and postprocessing together.
    window.dispatchEvent(new Event('resize'));
    if (current() === root) {
      const orientation = screen.orientation as ScreenOrientation & { lock?: (mode: 'landscape') => Promise<void> };
      try { await orientation?.lock?.('landscape'); } catch { /* Rotation may be locked by the OS. */ }
    }
  }, { signal });
}

const seen = 'rn.homeScreenHint';
const alertedEnemy = (v: CharacterView) => v.kind !== 'player' && v.hp > 0 && v.awareness === 'alert';

/** iPadOS can report a desktop Mac user agent. Only offer installation in an actual browser tab. */
function homeScreenHint(canvas: HTMLCanvasElement, layer: HTMLElement, signal: AbortSignal): DisplayUpdate | undefined {
  if (!/iPhone|iPad|iPod/.test(navigator.userAgent) && !(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return;
  try { if (localStorage.getItem(seen)) return; } catch { /* Private browsing: once this run. */ }
  let pending = false, hint: HTMLElement | undefined;
  const queue = () => { pending = true; };
  canvas.addEventListener('touchstart', queue, { signal, once: true });
  layer.addEventListener('touchstart', queue, { signal, once: true });
  let timer: number;
  const dismiss = () => {
    clearTimeout(timer);
    hint?.remove(); hint = undefined;
  };
  signal.addEventListener('abort', dismiss, { once: true });
  return (hud, views) => {
    if (!pending && !hint) return;
    if (layer.hidden || hud.player?.hitFlash || hud.affordances?.includes('cutArrow') || encounter(hud, views, false) ||
        views?.some(alertedEnemy)) {
      if (hint) dismiss();
      return;
    }
    if (!pending) return;
    pending = false;
    canvas.removeEventListener('touchstart', queue);
    layer.removeEventListener('touchstart', queue);
    hint = document.createElement('div');
    hint.className = 'rn-touch-install';
    hint.innerHTML = 'For full screen: Share → Add to Home Screen<button type="button" aria-label="Dismiss fullscreen tip">×</button>';
    hint.querySelector('button')!.addEventListener('click', dismiss, { signal });
    layer.after(hint);
    timer = window.setTimeout(dismiss, 8000);
    try { localStorage.setItem(seen, '1'); } catch { /* Storage is optional. */ }
  };
}
