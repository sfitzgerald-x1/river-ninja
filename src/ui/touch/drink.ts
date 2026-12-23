import type { HudView } from '../../core/contract';

/** The well's button: there only while he may drink, and one tap drinks. It is no gesture and no virtual key: a tap is
 *  queued until the game's fixed step takes it, so lifting the finger between steps cannot lose it. The game times the
 *  draught and breaks it off; the arc shows how far he has drunk, and taps meanwhile count for nothing. */
export function drinkButton(key: HTMLButtonElement) {
  const arc = key.querySelector('.progress')!;
  let shown = false, drinking = false, queued = false, offset = 100;
  key.hidden = true;
  return {
    /** Call alongside HUD updates, with null while play is stopped. Unchanged frames write nothing. */
    update(keepers: HudView['keepers']) {
      const says = keepers?.says;
      const open = says?.kind === 'wellOpen';
      const drunk = says?.kind === 'wellOpen' ? Math.min(1, Math.max(0, says.drinking)) : 0;
      if (!open || drunk > 0) queued = false;
      if (shown !== open) {
        shown = open;
        key.hidden = !open;
      }
      if (drinking !== drunk > 0) {
        drinking = drunk > 0;
        key.setAttribute('aria-disabled', String(drinking));
        key.setAttribute('aria-label', drinking ? 'Drinking' : 'Tap to drink');
      }
      const next = 100 - Math.round(100 * drunk);
      if (offset !== next) {
        offset = next;
        arc.setAttribute('stroke-dashoffset', String(next));
      }
    },
    /** A finger came down on it. Further taps before the game takes the first are the same tap. */
    tap() { if (shown && !drinking) queued = true; },
    /** True once per queued tap. */
    takeDrinkTap() {
      const tapped = queued;
      queued = false;
      return tapped;
    },
    /** Forget a tap not yet taken (blur, pause, death, end, dispose). */
    reset() { queued = false; },
  };
}
