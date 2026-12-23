// DOES HE MAKE A HEART BATTLE EASIER? (the lead) The lasting form, at night: 100 fights each way, and the hearts lost in all of them. (The median is 0
// hearts in all four and can show nothing.) The short form that only prints is shelterPrint.test.ts; how the fights are set up: shelter.testkit.ts.
import { expect, it } from 'vitest';
import { fights } from './shelter.testkit';

const FIGHTS = 100;
const LESS = 10; // THE LEAD: hearts in 100 fights that he may be off by chance
for (const shelter of [false, true])
  it(`with him casting, a player who fights two reds ${shelter ? 'from behind a crate' : 'in the open'} loses no fewer hearts in 100 battles than with him silent, less ten`, { timeout: 900_000 }, () => {
    const [is, silent] = [fights(FIGHTS, shelter, false), fights(FIGHTS, shelter, true)];
    expect.soft(silent.fans).toBe(0);
    expect.soft(is.fans).toBeGreaterThan(FIGHTS / 4);
    for (const o of [is, silent]) expect.soft(o.felled).toBeGreaterThan(0.5 * FIGHTS); // (he fights them, and does not only hide)
    if (shelter) expect.soft(is.hidden / is.time).toBeGreaterThan(0.5); // (he does shelter)
    expect.soft(is.total).toBeGreaterThanOrEqual(silent.total - LESS);
  });
