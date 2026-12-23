// "New run" asks before it forgets the run. One press used to forget the saved run and reload at once; now a press
// opens a small card over the pause sheet, "Start a new run? This run will be forgotten.", with two buttons. The safe
// one, "Keep playing", has the focus, and everything but the other button keeps the run.
//
// This file is the question's rules and touches no DOM: newRunCard.ts draws the card and hands it the presses and the
// keys (the tests give fakes).

export type Answer = 'keep' | 'forget';

/** What the card does for the question. */
export interface QuestionDeps {
  /** Put the card up. */
  show(): void;
  /** Take it down, and give the focus back to New run. */
  hide(): void;
  /** Put the focus on one of the two buttons. */
  focus(on: Answer): void;
  /** Forget the saved run and start over (the page reloads). */
  forget(): void;
}

export class NewRunQuestion {
  /** The card is up. The pause sheet's own keys are the question's while it is. */
  open = false;
  private on: Answer = 'keep'; // the button in focus
  private armed = true; // false while the key that opened the card may still be held
  private forgetting = false; // answered: the page is on its way to the new run

  constructor(private readonly deps: QuestionDeps) {}

  /** New run was pressed. `byKey`: without a pointer, so a key that pressed it may still be down. (The card says at
   *  once, with keyUp, when none is: Space presses on its way up, and a screen reader's press has no key.) */
  ask(byKey: boolean): void {
    if (this.open) return;
    this.open = true;
    this.on = 'keep';
    this.armed = !byKey; // the key that asked must come up before a key may answer
    this.deps.show();
    this.deps.focus('keep');
  }

  /** A key went down while the card is up; none of them reaches the game. `repeat`: the key is being held. */
  keyDown(code: string, repeat: boolean): void {
    if (!this.open || this.forgetting) return;
    switch (code) {
      case 'Escape':
      case 'KeyP': // the sheet's keys for "resume": here they only close the card
        this.answer('keep');
        return;
      case 'Enter':
      case 'NumpadEnter':
      case 'Space':
        if (this.armed && !repeat) this.answer(this.on);
        return;
      case 'Tab':
        this.move(this.on === 'keep' ? 'forget' : 'keep');
        return;
      case 'ArrowLeft':
      case 'KeyA':
        this.move('keep');
        return;
      case 'ArrowRight':
      case 'KeyD':
        this.move('forget');
        return;
      default: // the sheet's Z and every other key: nothing
    }
  }

  /** A key came up: whatever opened the card is no longer held. */
  keyUp(): void {
    this.armed = true;
  }

  /** The focus went to one of the buttons by itself (a pointer, the browser). */
  focused(on: Answer): void {
    this.on = on;
  }

  /** One of the two buttons was pressed: with a pointer, or without one (a screen reader's press is a click with no
   *  pointer). Without one it answers as a key does: not while the key that opened the card may still be held. */
  press(a: Answer, pointer = true): void {
    if (pointer || this.armed) this.answer(a);
  }

  /** A press outside the card. */
  outside(): void {
    this.answer('keep');
  }

  /** The game is no longer on its pause sheet: nothing is forgotten behind a running game. */
  dismiss(): void {
    if (this.open && !this.forgetting) this.close();
  }

  private move(to: Answer): void {
    this.on = to;
    this.deps.focus(to);
  }

  private answer(a: Answer): void {
    if (!this.open || this.forgetting) return;
    if (a === 'forget') {
      this.forgetting = true; // the card stays up, answered, until the page goes
      this.deps.forget();
      return;
    }
    this.close();
  }

  private close(): void {
    this.open = false;
    this.deps.hide();
  }
}
