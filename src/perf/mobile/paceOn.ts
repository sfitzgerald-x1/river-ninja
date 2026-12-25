// ?pace=30 draws 30 even pictures a second instead of as many as the phone can just manage (core/loop.ts, `Pace`), on the public site
// too: it changes no rule of the game. It stays for the visit, as ?stats=1 does (statsOn.ts); ?pace=0 or closing the tab ends it.
import type { Pace } from '../../core/loop';

const KEY = 'rn-pace';
/** Two steps in every picture, a third to catch up; what a slow moment asks beyond that is let go. */
export const PACE_30: Pace = { fps: 30, maxSteps: 3 };

export function paceOn(search: string, visit: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = () => sessionStorage): Pace | null {
  const asked = new URLSearchParams(search).get('pace');
  try {
    if (asked === '30') visit().setItem(KEY, '30');
    else if (asked !== null) visit().removeItem(KEY);
    return visit().getItem(KEY) === '30' ? PACE_30 : null;
  } catch {
    return asked === '30' ? PACE_30 : null; // (a browser that keeps nothing)
  }
}
