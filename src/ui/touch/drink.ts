import type { HudView } from '../../core/contract';

/** The well's button: there only while he may drink, and one tap drinks. It is no gesture and no virtual key: a tap is
 *  queued until the game's fixed step takes it, so lifting the finger between steps cannot lose it. The game times the
 *  draught and breaks it off; the arc shows how far he has drunk, and taps meanwhile count for nothing. A tap is for the
 *  well shown when the finger came down, and never for another. */
export function drinkButton(key: HTMLButtonElement) {
  const arc = key.querySelector('.progress')!;
  // Wells are `gateId`s, and 0 is one: compare with null. `owner` is the finger of the queued tap until it lifts.
  let well: number | null = null, queued: number | null = null, owner: number | null = null;
  let busy = false, offset = 100;
  key.hidden = true;
  return {
    /** Call alongside HUD updates, with null while play is stopped. Unchanged frames write nothing. */
    update(keepers: HudView['keepers']) {
      const says = keepers?.says;
      const shown = keepers && says?.kind === 'wellOpen' ? keepers.gateId : null;
      const drunk = says?.kind === 'wellOpen' ? Math.min(1, Math.max(0, says.drinking)) : 0;
      const drinking = drunk > 0;
      if (shown !== well || drinking) queued = null;
      well = shown;
      const hide = shown === null;
      if (key.hidden !== hide) key.hidden = hide;
      if (busy !== drinking) {
        busy = drinking;
        key.setAttribute('aria-disabled', String(busy));
        key.setAttribute('aria-label', busy ? 'Drinking' : 'Tap to drink');
      }
      const next = 100 - Math.round(100 * drunk);
      if (offset !== next) {
        offset = next;
        arc.setAttribute('stroke-dashoffset', String(next));
      }
    },
    /** Finger `id` came down on it. Further taps before the game takes the first are the same tap. */
    tap(id: number) {
      if (well === null || busy || queued !== null) return;
      queued = well;
      owner = id;
    },
    /** Finger `id` is gone. Cancelled, it takes back its tap if the game has not taken it; lifted, the tap stands and is
     *  no finger's, since the browser may use the id again before the next step. */
    end(id: number, cancelled: boolean) {
      if (id !== owner) return;
      owner = null;
      if (cancelled) queued = null;
    },
    /** The `gateId` of the well tapped, once per queued tap; null when there is none. */
    takeDrinkTap(): number | null {
      const tapped = queued;
      queued = null;
      return tapped;
    },
    /** Forget a tap not yet taken (blur, pause, death, end, dispose). */
    reset() { queued = null; },
  };
}
