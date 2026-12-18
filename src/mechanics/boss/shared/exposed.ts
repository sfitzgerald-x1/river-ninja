// `CharacterView.exposedLeft` (the captain's optional contract field): the seconds LEFT in the current exposed window,
// recoveries included; absent when he is not exposed. One typed helper until the field is on main (then spread directly).
import type { CharacterView } from '../../../core/contract';

/** `{ exposedLeft }` while exposed (a positive remaining window), else nothing. */
export function exposedLeftView(exposed: boolean, left: number): Partial<CharacterView> {
  return exposed && left > 0 ? ({ exposedLeft: left } as Partial<CharacterView>) : {};
}
