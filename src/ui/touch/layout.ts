import type { Gestures, StickMode } from './gestures';
import { seal } from './ink';

const key = 'river-ninja.touch.controls';

/** The last double-push action survives a detour through Classic. Storage is optional. */
export function stickPreference() {
  let stored: string | null = null;
  try { stored = localStorage.getItem(key); } catch { /* private browsing */ }
  let enabled = stored === 'dodge' || stored === 'sprint';
  let action: 'dodge' | 'sprint' = stored === 'sprint' || stored === 'classic-sprint' ? 'sprint' : 'dodge';
  function save() {
    try { localStorage.setItem(key, enabled ? action : `classic-${action}`); } catch { /* keep this session */ }
  }
  return {
    get mode(): StickMode { return enabled ? action : 'classic'; },
    toggleLayout() { enabled = !enabled; save(); },
    toggleAction() { action = action === 'dodge' ? 'sprint' : 'dodge'; save(); },
  };
}

/** A sibling of the hidden game pad, just like Resume. Never mounted for mouse-only play. */
export function touchLayout(gestures: Gestures, button: HTMLButtonElement, stickLabel: HTMLElement, signal: AbortSignal) {
  const pref = stickPreference();
  const menu = document.createElement('button');
  menu.type = 'button'; menu.className = 'rn-touch-layout'; menu.hidden = true;
  const classic = button.innerHTML;
  function paint() {
    const mode = pref.mode, left = mode !== 'classic';
    gestures.setMode(mode);
    menu.innerHTML = `<span>Controls ⇄</span>${left ? 'Left-thumb dodge' : 'Classic'}`;
    menu.setAttribute('aria-label', left ? 'Left-thumb dodge on. Switch to Classic' : 'Classic controls. Switch to Left-thumb dodge');
    menu.setAttribute('aria-pressed', String(left));
    button.classList.toggle('stick-mode', left);
    button.classList.remove('switched');
    button.innerHTML = left ? seal(mode, 109) : classic;
    const word = mode === 'sprint' ? 'Sprint' : 'Dodge';
    stickLabel.classList.toggle('double-push', left);
    stickLabel.textContent = left ? `Push twice: ${word}` : 'Move';
    button.setAttribute('aria-label', left ? `Double push: ${word}. Tap to switch to ${mode === 'sprint' ? 'Dodge' : 'Sprint'}` : 'Dodge');
  }
  paint();
  menu.addEventListener('click', () => { pref.toggleLayout(); paint(); }, { signal });
  document.body.append(menu);
  return {
    menu,
    switchAction() {
      if (pref.mode === 'classic') return false;
      pref.toggleAction(); paint();
      void button.offsetWidth;
      button.classList.add('switched');
      return true;
    },
  };
}
