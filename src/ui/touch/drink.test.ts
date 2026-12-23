import { expect, it, vi } from 'vitest';
import type { HudView } from '../../core/contract';
import { drinkButton } from './drink';
import { abilityButtons, buttons } from './gestures';
import { seal } from './ink';

type Says = NonNullable<NonNullable<HudView['keepers']>['says']>;
const line = (says?: Says): HudView['keepers'] => ({ gateId: 1, says, total: 3, fallen: 3, living: [], open: false });
const open = (drinking = 0) => line({ kind: 'wellOpen', drinking });

function setup() {
  const arc = { setAttribute: vi.fn() };
  // Count writes to `hidden`: each one is a DOM write.
  const hides: boolean[] = [];
  const key = {
    get hidden() { return hides[hides.length - 1]; },
    set hidden(v: boolean) { hides.push(v); },
    setAttribute: vi.fn(),
    querySelector: () => arc,
  };
  return { arc, hides, key, drink: drinkButton(key as unknown as HTMLButtonElement) };
}

it('is no generic button, so never a virtual key', () => {
  expect(buttons).toEqual(['jump', 'dodge', 'throw', 'sneak', 'lock', 'heavy', ...abilityButtons]);
});

it('has its word, one drop and an empty arc', () => {
  const svg = seal('drink', 0);
  expect(svg).toMatch(/<text[^>]*>Drink<\/text>/);
  expect(svg.match(/class="mark"/g)).toHaveLength(1);
  expect(svg).toContain('class="progress"');
  expect(svg).toContain('stroke-dashoffset="100"');
});

it('is there, and takes taps, only while the well is open to him', () => {
  const { key, drink } = setup();
  expect(key.hidden).toBe(true);
  drink.tap();
  expect(drink.takeDrinkTap()).toBe(false);
  const others: HudView['keepers'][] = [undefined, null, line(), line({ kind: 'all', left: 2 }),
    line({ kind: 'boss', name: 'the Bandit King' }), line({ kind: 'well', left: 1 }),
    line({ kind: 'wellShut', name: 'the Bandit King' }), line({ kind: 'wellHunted' }), line({ kind: 'wellWaits' })];
  for (const other of others) {
    drink.update(open());
    expect(key.hidden).toBe(false);
    drink.update(other);
    expect(key.hidden).toBe(true);
    drink.tap();
    expect(drink.takeDrinkTap()).toBe(false);
  }
});

it('gives one tap once, at once, however long the finger stays', () => {
  const { drink } = setup();
  drink.update(open());
  expect(drink.takeDrinkTap()).toBe(false);
  drink.tap();
  // Taken before any HUD update; the finger is still down through all that follows.
  expect(drink.takeDrinkTap()).toBe(true);
  for (let i = 0; i < 5; i++) {
    expect(drink.takeDrinkTap()).toBe(false);
    drink.update(open());
  }
  expect(drink.takeDrinkTap()).toBe(false);
});

it('keeps a tap over HUD updates until the game takes it', () => {
  const { drink } = setup();
  drink.update(open());
  drink.tap();
  drink.update(open());
  drink.update(open());
  expect(drink.takeDrinkTap()).toBe(true);
  expect(drink.takeDrinkTap()).toBe(false);
});

it('counts several taps in one step as one', () => {
  const { drink } = setup();
  drink.update(open());
  drink.tap(); drink.tap(); drink.tap();
  expect(drink.takeDrinkTap()).toBe(true);
  expect(drink.takeDrinkTap()).toBe(false);
});

it('ignores taps while he drinks, drops a queued one, and does not start again by itself', () => {
  const { drink } = setup();
  drink.update(open());
  drink.tap();
  // Even a sip too small to move the arc is a draught under way.
  drink.update(open(0.001));
  expect(drink.takeDrinkTap()).toBe(false);
  drink.tap();
  expect(drink.takeDrinkTap()).toBe(false);
  drink.update(open(0.5));
  drink.tap();
  drink.update(open());
  expect(drink.takeDrinkTap()).toBe(false);
});

it('takes a fresh tap after the draught is broken off', () => {
  const { drink, arc } = setup();
  drink.update(open());
  drink.tap();
  expect(drink.takeDrinkTap()).toBe(true);
  drink.update(open(0.4));
  drink.update(open());
  expect(arc.setAttribute).toHaveBeenLastCalledWith('stroke-dashoffset', '100');
  drink.tap();
  expect(drink.takeDrinkTap()).toBe(true);
});

it('forgets a queued tap when it vanishes, and is ready again when it is back', () => {
  const { drink, key, arc } = setup();
  drink.update(open());
  drink.tap();
  drink.update(line({ kind: 'wellHunted' }));
  expect(drink.takeDrinkTap()).toBe(false);
  drink.update(open());
  expect(drink.takeDrinkTap()).toBe(false);

  // Gone in the middle of a draught: back with an empty arc and its own name.
  drink.update(open(0.4));
  drink.update(null);
  expect(arc.setAttribute).toHaveBeenLastCalledWith('stroke-dashoffset', '100');
  expect(key.setAttribute.mock.calls.slice(-2)).toEqual([['aria-disabled', 'false'], ['aria-label', 'Tap to drink']]);
  drink.update(open());
  drink.tap();
  expect(drink.takeDrinkTap()).toBe(true);
});

it('forgets a queued tap on reset, and takes the next', () => {
  const { drink, key } = setup();
  drink.update(open());
  drink.tap();
  drink.reset();
  expect(drink.takeDrinkTap()).toBe(false);
  expect(key.hidden).toBe(false);
  drink.tap();
  expect(drink.takeDrinkTap()).toBe(true);
});

it('fills with the draught and writes nothing while nothing changes', () => {
  const { drink, arc, hides, key } = setup();
  drink.update(null);
  expect(hides).toEqual([true]);
  for (const drinking of [0, 0, 0.5, 0.5, 0.501, 1, 1, 0, 0]) drink.update(open(drinking));
  expect(arc.setAttribute.mock.calls).toEqual([
    ['stroke-dashoffset', '50'], ['stroke-dashoffset', '0'], ['stroke-dashoffset', '100'],
  ]);
  expect(key.setAttribute.mock.calls).toEqual([
    ['aria-disabled', 'true'], ['aria-label', 'Drinking'],
    ['aria-disabled', 'false'], ['aria-label', 'Tap to drink'],
  ]);
  expect(hides).toEqual([true, false]);
});
