// The short form of shelter.test.ts: it shows the figures and judges nothing.
import { it } from 'vitest';
import { fights } from './shelter.testkit';

it('ONLY PRINTS: hearts lost in a battle with two reds, him casting or silent, in the open and from behind a crate (judged at night, shelter.test.ts)', { timeout: 300_000 }, () => {
  for (const shelter of [false, true]) for (const silent of [false, true]) fights(5, shelter, silent);
});
