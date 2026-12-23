import { describe, expect, it } from 'vitest';
import { NewRunQuestion, type Answer } from './newRunQuestion';

/** The card as the question sees it, and a saved run that only `forget` may lose. */
function rig() {
  const card = { up: false, focus: null as Answer | 'new run' | null, shown: 0, hidden: 0 };
  const save = { run: 'floor 3, two shrines', forgotten: 0 };
  const q = new NewRunQuestion({
    show: () => { card.up = true; card.shown += 1; },
    hide: () => { card.up = false; card.hidden += 1; card.focus = 'new run'; },
    focus: (on) => { card.focus = on; },
    forget: () => { save.run = ''; save.forgotten += 1; },
  });
  return { q, card, save };
}
const kept = (r: ReturnType<typeof rig>) => r.save.run === 'floor 3, two shrines' && r.save.forgotten === 0;

describe('New run asks before it forgets the run', () => {
  it('a press opens the card, with the focus on the safe button, and forgets nothing', () => {
    const r = rig();
    r.q.ask(false);
    expect(r.q.open).toBe(true); expect(r.card.up).toBe(true); expect(r.card.focus).toBe('keep');
    expect(kept(r)).toBe(true);
    r.q.ask(false); // a second press on New run under the card: still one card
    expect(r.card.shown).toBe(1);
  });

  it('every way out but the New run button keeps the run, and gives the focus back to New run', () => {
    const ways: [string, (q: NewRunQuestion) => void][] = [
      ['Esc', (q) => q.keyDown('Escape', false)],
      ['P, the sheet\'s own key to resume', (q) => q.keyDown('KeyP', false)],
      ['a press outside the card', (q) => q.outside()],
      ['Keep playing', (q) => q.press('keep')],
      ['Enter on the safe button', (q) => q.keyDown('Enter', false)],
      ['Space on the safe button', (q) => q.keyDown('Space', false)],
      ['the game leaving its pause', (q) => q.dismiss()],
    ];
    for (const [name, way] of ways) {
      const r = rig();
      r.q.ask(false); way(r.q);
      expect(r.q.open, name).toBe(false); expect(r.card.up, name).toBe(false);
      expect(r.card.focus, name).toBe('new run');
      expect(kept(r), name).toBe(true);
    }
  });

  it('only the New run button forgets: pressed, or with Enter once the focus was moved onto it', () => {
    const pressed = rig();
    pressed.q.ask(false); pressed.q.press('forget');
    expect(pressed.save.forgotten).toBe(1); expect(pressed.save.run).toBe('');
    for (const move of ['Tab', 'ArrowRight', 'KeyD']) {
      const r = rig();
      r.q.ask(false); r.q.keyDown(move, false);
      expect(r.card.focus).toBe('forget'); expect(kept(r)).toBe(true);
      r.q.keyDown('Enter', false);
      expect(r.save.forgotten).toBe(1);
    }
    const back = rig(); // onto it and off again: Enter keeps the run
    back.q.ask(false); back.q.keyDown('Tab', false); back.q.keyDown('Tab', false);
    expect(back.card.focus).toBe('keep');
    back.q.keyDown('Enter', false);
    expect(kept(back)).toBe(true); expect(back.q.open).toBe(false);
    const byPointer = rig(); // the focus put on New run by a pointer, then Enter
    byPointer.q.ask(false); byPointer.q.focused('forget'); byPointer.q.keyDown('Enter', false);
    expect(byPointer.save.forgotten).toBe(1);
  });

  it('the key that opened the card answers nothing while it is still held', () => {
    const r = rig();
    r.q.ask(true); // Enter on New run
    r.q.keyDown('Enter', true); r.q.keyDown('Enter', true); // the held key repeating
    r.q.keyDown('Enter', false); // or seen again as new before it came up
    expect(r.q.open).toBe(true); expect(kept(r)).toBe(true);
    r.q.keyDown('Tab', false); // even with the focus moved onto New run meanwhile
    r.q.keyDown('Enter', true);
    expect(kept(r)).toBe(true);
    r.q.keyUp(); // released: now Enter answers for the button in focus
    r.q.keyDown('Enter', true); // (a repeat never does)
    expect(kept(r)).toBe(true);
    r.q.keyDown('Enter', false);
    expect(r.save.forgotten).toBe(1);
  });

  it('a press with no pointer (a screen reader\'s) answers once on either button, as a pointer\'s does', () => {
    for (const byKey of [false, true]) { // New run itself pressed with a pointer, or without one and no key down
      const keep = rig();
      keep.q.ask(byKey); if (byKey) keep.q.keyUp(); // (the card says so as it goes up)
      keep.q.press('keep', false); keep.q.press('keep', false);
      expect(keep.q.open).toBe(false); expect(keep.card.hidden).toBe(1); expect(kept(keep)).toBe(true);
      const forget = rig();
      forget.q.ask(byKey); if (byKey) forget.q.keyUp();
      forget.q.press('forget', false); forget.q.press('forget', false);
      expect(forget.save.forgotten).toBe(1);
    }
  });

  it('while the Enter that opened the card is held, a press with no pointer answers nothing either; a pointer does', () => {
    const r = rig();
    r.q.ask(true); // Enter on New run, still down
    r.q.keyDown('Enter', true); r.q.press('keep', false); r.q.press('forget', false);
    expect(r.q.open).toBe(true); expect(kept(r)).toBe(true);
    r.q.press('keep'); // a finger or the mouse meanwhile is an answer
    expect(r.q.open).toBe(false); expect(kept(r)).toBe(true);
    const up = rig();
    up.q.ask(true); up.q.keyDown('Enter', true); up.q.keyUp(); // released
    up.q.press('forget', false);
    expect(up.save.forgotten).toBe(1);
  });

  it('opened with nothing held (Space, which presses on its way up), the first Enter or Space answers', () => {
    for (const code of ['Enter', 'Space']) {
      const r = rig();
      r.q.ask(true); r.q.keyUp(); // the card, as it goes up: no key is down
      r.q.keyDown(code, false);
      expect(r.q.open).toBe(false); expect(kept(r)).toBe(true);
    }
  });

  it('the pause sheet\'s other keys, and any other key, do nothing while the card is up', () => {
    const r = rig();
    r.q.ask(false);
    for (const code of ['KeyZ', 'KeyW', 'KeyX', 'KeyR', 'KeyF', 'KeyE', 'KeyQ', 'Digit1', 'ShiftLeft', 'Backspace']) r.q.keyDown(code, false);
    expect(r.q.open).toBe(true); expect(r.card.focus).toBe('keep'); expect(kept(r)).toBe(true);
  });

  it('once it is forgetting, nothing answers again; with no card up, keys and presses are nothing', () => {
    const r = rig();
    r.q.ask(false); r.q.press('forget'); r.q.press('forget'); r.q.keyDown('Enter', false); r.q.keyDown('Escape', false); r.q.outside(); r.q.dismiss();
    expect(r.save.forgotten).toBe(1); expect(r.card.up).toBe(true); // the card stays, answered, until the page goes
    const idle = rig();
    idle.q.keyDown('Enter', false); idle.q.press('forget'); idle.q.outside(); idle.q.dismiss();
    expect(kept(idle)).toBe(true); expect(idle.card.shown).toBe(0); expect(idle.card.hidden).toBe(0);
  });
});
