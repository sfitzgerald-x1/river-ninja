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

  // Is the key that pressed New run still down as the card goes up? Enter presses a button on its way down and may be;
  // Space presses on its way up, and a screen reader's press has no key: then the card answers from the first press.
  let held = false;
  pill.addEventListener('keydown', (e) => {
    held = e.code === 'Enter' || e.code === 'NumpadEnter';
    if (held && e.repeat) e.preventDefault(); // a key held down presses New run once, not again and again
  });
  for (const gone of ['keyup', 'blur']) pill.addEventListener(gone, () => { held = false; });

  const question = new NewRunQuestion({
    show() {
      card.hidden = false;
      if (!held) question.keyUp();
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

  // Enter and Space are the question's own, taken above before they can click. A click with no pointer (no `detail`)
  // is then a screen reader's press, and answers like one.
  for (const a of ['keep', 'forget'] as const) {
    buttons[a].addEventListener('click', (e) => question.press(a, e.detail > 0));
    buttons[a].addEventListener('focus', () => question.focused(a));
  }
  card.addEventListener('click', (e) => { if (e.target === card) question.outside(); });
  return question;
}
