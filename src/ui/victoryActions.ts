import type { RunView } from '../core/contract';
import { actionOpacity, VICTORY_IN, victoryLayout } from './victory';
import './victory.css';

/** A skip is not a replay. Keep capturing through the frame that actually paints the
 * final score, even when a second event arrives before the browser can redraw. */
export function victoryReveal(target: EventTarget, reduced: boolean, start: number) {
  const listeners = new AbortController();
  let skipped = reduced;
  const finish = (event: Event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    skipped = true;
  };
  for (const type of ['keydown', 'pointerdown', 'click']) {
    target.addEventListener(type, finish, { capture: true, signal: listeners.signal });
  }
  return {
    age: (now: number) => skipped ? VICTORY_IN : Math.max(0, (now - start) / 1000),
    release: () => listeners.abort(),
  };
}

/** Keep the game's links (including the real share intent, Tab order and practice-run
 * visibility). Only a full victory takes them out of their normal stacked layout. */
export function victoryActions() {
  const again = document.querySelector<HTMLButtonElement>('.rn-again');
  const share = document.querySelector<HTMLAnchorElement>('.rn-share');
  if (!again || !share) return;
  const row = document.createElement('div');
  row.className = 'rn-victory';
  row.inert = true;
  again.before(row);
  row.append(again, share);
  const reveal = victoryReveal(window, matchMedia('(prefers-reduced-motion: reduce)').matches, performance.now());
  return {
    age: () => reveal.age(performance.now()),
    painted(w: number, h: number, run: RunView, touch: boolean, age: number) {
      row.style.top = `${victoryLayout(w, h, run, touch).controls}px`;
      row.classList.toggle('touch', touch);
      row.style.opacity = String(actionOpacity(age));
      if (age >= VICTORY_IN && row.inert) {
        row.inert = false;
        reveal.release();
      }
    },
    dispose() {
      reveal.release();
      again.hidden = share.hidden = true;
      row.replaceWith(again, share);
    },
  };
}
