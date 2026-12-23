import { expect, it, vi } from 'vitest';
import type { HudView } from '../../core/contract';
import { drinkButton } from './drink';
import { abilityButtons, buttons } from './gestures';
import { seal } from './ink';

type Says = NonNullable<NonNullable<HudView['keepers']>['says']>;
const line = (says?: Says, gateId = 1): HudView['keepers'] => ({ gateId, says, total: 3, fallen: 3, living: [], open: false });
const open = (drinking = 0, gateId = 1) => line({ kind: 'wellOpen', drinking }, gateId);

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
  drink.tap(1);
  expect(drink.takeDrinkTap()).toBeNull();
  const others: HudView['keepers'][] = [undefined, null, line(), line({ kind: 'all', left: 2 }),
    line({ kind: 'boss', name: 'the Bandit King' }), line({ kind: 'well', left: 1 }),
    line({ kind: 'wellShut', name: 'the Bandit King' }), line({ kind: 'wellHunted' }), line({ kind: 'wellWaits' })];
  for (const other of others) {
    drink.update(open());
    expect(key.hidden).toBe(false);
    drink.update(other);
    expect(key.hidden).toBe(true);
    drink.tap(1);
    expect(drink.takeDrinkTap()).toBeNull();
  }
});

it('gives one tap once, at once, however long the finger stays', () => {
  const { drink } = setup();
  drink.update(open());
  expect(drink.takeDrinkTap()).toBeNull();
  drink.tap(1);
  // Taken before any HUD update; the finger is still down through all that follows.
  expect(drink.takeDrinkTap()).toBe(1);
  for (let i = 0; i < 5; i++) {
    expect(drink.takeDrinkTap()).toBeNull();
    drink.update(open());
  }
  expect(drink.takeDrinkTap()).toBeNull();
});

it('keeps a tap over HUD updates until the game takes it', () => {
  const { drink } = setup();
  drink.update(open());
  drink.tap(1);
  drink.update(open());
  drink.update(open());
  expect(drink.takeDrinkTap()).toBe(1);
  expect(drink.takeDrinkTap()).toBeNull();
});

it('counts several taps in one step as one', () => {
  const { drink } = setup();
  drink.update(open());
  drink.tap(1); drink.tap(2); drink.tap(3);
  expect(drink.takeDrinkTap()).toBe(1);
  expect(drink.takeDrinkTap()).toBeNull();
});

it('ignores taps while he drinks, drops a queued one, and does not start again by itself', () => {
  const { drink } = setup();
  drink.update(open());
  drink.tap(1);
  // Even a sip too small to move the arc is a draught under way.
  drink.update(open(0.001));
  expect(drink.takeDrinkTap()).toBeNull();
  drink.tap(1);
  expect(drink.takeDrinkTap()).toBeNull();
  drink.update(open(0.5));
  drink.tap(1);
  drink.update(open());
  expect(drink.takeDrinkTap()).toBeNull();
});

it('takes a fresh tap after the draught is broken off', () => {
  const { drink, arc } = setup();
  drink.update(open());
  drink.tap(1);
  expect(drink.takeDrinkTap()).toBe(1);
  drink.update(open(0.4));
  drink.update(open());
  expect(arc.setAttribute).toHaveBeenLastCalledWith('stroke-dashoffset', '100');
  drink.tap(1);
  expect(drink.takeDrinkTap()).toBe(1);
});

it('forgets a queued tap when it vanishes, and is ready again when it is back', () => {
  const { drink, key, arc } = setup();
  drink.update(open());
  drink.tap(1);
  drink.update(line({ kind: 'wellHunted' }));
  expect(drink.takeDrinkTap()).toBeNull();
  drink.update(open());
  expect(drink.takeDrinkTap()).toBeNull();

  // Gone in the middle of a draught: back with an empty arc and its own name.
  drink.update(open(0.4));
  drink.update(null);
  expect(arc.setAttribute).toHaveBeenLastCalledWith('stroke-dashoffset', '100');
  expect(key.setAttribute.mock.calls.slice(-2)).toEqual([['aria-disabled', 'false'], ['aria-label', 'Tap to drink']]);
  drink.update(open());
  drink.tap(1);
  expect(drink.takeDrinkTap()).toBe(1);
});

it('forgets a queued tap on reset, and takes the next', () => {
  const { drink, key } = setup();
  drink.update(open());
  drink.tap(1);
  drink.reset();
  expect(drink.takeDrinkTap()).toBeNull();
  expect(key.hidden).toBe(false);
  drink.tap(1);
  expect(drink.takeDrinkTap()).toBe(1);
});

it('takes back a tap cancelled before the game takes it, and not after', () => {
  const { drink } = setup();
  drink.update(open());
  drink.tap(7);
  drink.end(7, true);
  expect(drink.takeDrinkTap()).toBeNull();

  drink.tap(7);
  expect(drink.takeDrinkTap()).toBe(1);
  drink.end(7, true);
  expect(drink.takeDrinkTap()).toBeNull();
  drink.tap(8);
  expect(drink.takeDrinkTap()).toBe(1);
});

it('keeps a tap when its finger lifts, even if the id is used again and cancelled', () => {
  const { drink } = setup();
  drink.update(open());
  drink.tap(7);
  drink.end(7, false);
  drink.tap(7); // still the same tap: the new finger must not own it
  drink.end(7, true);
  expect(drink.takeDrinkTap()).toBe(1);
  expect(drink.takeDrinkTap()).toBeNull();
});

it('keeps a tap when another finger is cancelled, even one that tapped after it', () => {
  const { drink } = setup();
  drink.update(open());
  drink.tap(0);
  drink.tap(2);
  drink.end(1, true);
  drink.end(2, true);
  expect(drink.takeDrinkTap()).toBe(1);

  // The first finger still owns its tap after all that.
  drink.tap(0);
  drink.tap(2);
  drink.end(2, true);
  drink.end(0, true);
  expect(drink.takeDrinkTap()).toBeNull();
});

it('drops a tap when another well takes its place, and drinks there only on another tap', () => {
  const { drink, hides } = setup();
  drink.update(open(0, 1));
  drink.tap(7);
  drink.update(open(0, 2));
  expect(drink.takeDrinkTap()).toBeNull();
  drink.tap(8);
  expect(drink.takeDrinkTap()).toBe(2);

  // There and back between two steps: the old tap stays dropped.
  drink.tap(9);
  drink.update(open(0, 1));
  drink.update(open(0, 2));
  expect(drink.takeDrinkTap()).toBeNull();
  // The button never blinked.
  expect(hides).toEqual([true, false]);
});

it('takes well 0 for a well', () => {
  const { drink, key } = setup();
  drink.update(open(0, 0));
  expect(key.hidden).toBe(false);
  drink.tap(0);
  drink.update(open(0, 0));
  expect(drink.takeDrinkTap()).toBe(0);
  expect(drink.takeDrinkTap()).toBeNull();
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
