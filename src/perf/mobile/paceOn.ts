// 30 even pictures a second instead of as many as the device can just manage (core/loop.ts, `Pace`): on a phone without being asked (the
// user on his own, 2026-12-25: "it feels much better"), elsewhere only with ?pace=30. ?pace=off ends it anywhere. It changes no rule of the
// game, so it works on the public site too, and what the address asks stays for the visit, as ?stats=1 does (statsOn.ts): the game starts
// itself anew without it (New run).
import type { Pace } from '../../core/loop';

const KEY = 'rn-pace';
/** Two steps in every picture, a third to catch up; what a slow moment asks beyond that is let go. */
export const PACE_30: Pace = { fps: 30, maxSteps: 3 };

/** `phone`: played mainly by touch (`pointer: coarse`). */
export function paceOn(search: string, phone: boolean, visit: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = () => sessionStorage): Pace | null {
  const asked = new URLSearchParams(search).get('pace');
  let wish = asked === '30' ? '30' : asked === 'off' || asked === '0' ? 'off' : null;
  try {
    if (wish) visit().setItem(KEY, wish);
    else if (asked !== null) visit().removeItem(KEY); // (no pace we know: as if nothing had been asked)
    wish = visit().getItem(KEY);
  } catch {
    // (a browser that keeps nothing: this start goes by the address alone)
  }
  return wish === '30' || (phone && wish !== 'off') ? PACE_30 : null;
}
