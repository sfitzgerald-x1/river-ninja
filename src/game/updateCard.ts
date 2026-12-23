// The map-update card (user: "Ask them: start fresh or continue, with 'start fresh' highlighted"): shown over the loading
// screen when the run in progress was saved before a big update of the map (mapEdition.ts). Play, and its clock, wait for
// the answer. Styled in style.css (.rn-update) after the pause screen's buttons.
//
// Mouse and touch: the two buttons. Keys: Enter = start fresh (or the button in focus); left hand: A / D or Tab moves
// between the two, Space or E takes the one in focus.

type Choice = 'fresh' | 'continue';

/** What a key does on the card, with `on` in focus: take a choice, move the focus, or nothing. */
export function cardKey(code: string, on: Choice): { take: Choice } | { focus: Choice } | null {
  switch (code) {
    case 'Enter':
    case 'NumpadEnter':
    case 'Space':
    case 'KeyE':
      return { take: on };
    case 'KeyA':
    case 'ArrowLeft':
      return { focus: 'fresh' };
    case 'KeyD':
    case 'ArrowRight':
      return { focus: 'continue' };
    case 'Tab':
      return { focus: on === 'fresh' ? 'continue' : 'fresh' };
    default:
      return null;
  }
}

/** Show the card. Resolves when the player has chosen to continue and `keep` is done: until his answer is stored (or cannot be) the card stays,
 *  or a reload would ask him again what he believes he has answered. `startFresh` leaves the page (a new run), so it never resolves. */
export function askUpdate(news: string, startFresh: () => void, keep: () => Promise<unknown>): Promise<void> {
  const card = document.createElement('div');
  card.className = 'rn-update';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-labelledby', 'rn-update-title');
  card.setAttribute('aria-describedby', 'rn-update-news');
  card.innerHTML =
    '<div class="rn-update-sheet"><h2 id="rn-update-title">The valley has changed since your last run</h2><p id="rn-update-news"></p>' +
    '<div class="rn-update-row">' +
    '<button type="button" class="rn-update-fresh"><span class="rn-newrun-seal" aria-hidden="true">新</span>Start fresh</button>' +
    '<button type="button" class="rn-update-continue">Continue</button></div></div>';
  (card.querySelector('#rn-update-news') as HTMLElement).textContent = news;
  const buttons: Record<Choice, HTMLButtonElement> = {
    fresh: card.querySelector('.rn-update-fresh')!,
    continue: card.querySelector('.rn-update-continue')!,
  };
  document.body.appendChild(card);
  buttons.fresh.focus();
  return new Promise((done) => {
    let taken = false;
    const take = (c: Choice) => {
      if (taken) return;
      taken = true;
      buttons.fresh.disabled = buttons.continue.disabled = true;
      buttons[c].classList.add('rn-update-taken'); // (his press has counted, although the card may stay for a moment)
      if (c === 'fresh') {
        window.removeEventListener('keydown', onKey, true);
        startFresh(); // (the page is on its way to the new run)
        return;
      }
      const close = () => {
        window.removeEventListener('keydown', onKey, true);
        card.remove();
        done();
      };
      keep().then(close, close);
    };
    // ahead of the game's own key handling, which must not see the card's keys
    const onKey = (e: KeyboardEvent) => {
      const act = cardKey(e.code, document.activeElement === buttons.continue ? 'continue' : 'fresh');
      if (!act || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if ('focus' in act) buttons[act.focus].focus();
      else if (!e.repeat) take(act.take);
    };
    window.addEventListener('keydown', onKey, true);
    buttons.fresh.addEventListener('click', () => take('fresh'));
    buttons.continue.addEventListener('click', () => take('continue'));
  });
}
