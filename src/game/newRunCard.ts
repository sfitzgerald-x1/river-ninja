// The card "New run" asks with (newRunQuestion.ts has its rules): the map-update card's paper sheet and pills
// (style.css, .rn-update), over the pause sheet. "Keep playing" is the paper pill and has the focus; "New run" is the
// ink pill with the red seal, the same the player pressed. A press outside the sheet keeps the run.
import { NewRunQuestion, type Answer } from './newRunQuestion';

/** Make the question for `pill` (the New run button). `forget` forgets the saved run and starts over. */
export function newRunCard(doc: Document, pill: HTMLElement, forget: () => void): NewRunQuestion {
  const card = doc.createElement('div');
  card.className = 'rn-update rn-ask';
  card.hidden = true;
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-labelledby', 'rn-ask-title');
  card.setAttribute('aria-describedby', 'rn-ask-what');
  card.innerHTML =
    '<div class="rn-update-sheet"><h2 id="rn-ask-title">Start a new run?</h2><p id="rn-ask-what">This run will be forgotten.</p>' +
    '<div class="rn-update-row">' +
    '<button type="button" class="rn-update-continue">Keep playing</button>' +
    '<button type="button" class="rn-update-fresh"><span class="rn-newrun-seal" aria-hidden="true">新</span>New run</button></div></div>';
  const buttons: Record<Answer, HTMLButtonElement> = {
    keep: card.querySelector('.rn-update-continue')!,
    forget: card.querySelector('.rn-update-fresh')!,
  };
  doc.body.appendChild(card);
  const view = doc.defaultView;

  // ahead of the game's own key handling, which must see none of the card's keys (the sheet's Esc, P, Tab and Z among
  // them); a browser's own shortcuts pass
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    question.keyDown(e.code, e.repeat);
  };
  const onKeyUp = () => question.keyUp(); // not stopped: the game must see its keys come up

  const question = new NewRunQuestion({
    show() {
      card.hidden = false;
      view?.addEventListener('keydown', onKeyDown, true);
      view?.addEventListener('keyup', onKeyUp, true);
    },
    hide() {
      card.hidden = true;
      view?.removeEventListener('keydown', onKeyDown, true);
      view?.removeEventListener('keyup', onKeyUp, true);
      pill.focus();
    },
    focus: (on) => buttons[on].focus(),
    forget() {
      buttons.keep.disabled = buttons.forget.disabled = true; // (the page is on its way to the new run)
      forget();
    },
  });

  // Pointers only: Enter and Space are the question's own (a click without a pointer has no `detail`).
  for (const a of ['keep', 'forget'] as const) {
    buttons[a].addEventListener('click', (e) => { if (e.detail > 0) question.press(a); });
    buttons[a].addEventListener('focus', () => question.focused(a));
  }
  card.addEventListener('click', (e) => { if (e.target === card) question.outside(); });
  return question;
}
