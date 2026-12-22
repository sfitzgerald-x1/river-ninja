// The forest hunt's options from the link (dropped with huntTrial.ts and its hook in src/game/main.ts once the user picks).
import { beforeEach, expect, it } from 'vitest';
import { HUNT_PUNISH, HUNT_SNARE, HUNT_STAND, HUNT_WAVES } from './hunt';
import { applyHuntTrial } from './huntTrial';

const tunables = () => JSON.parse(JSON.stringify({ HUNT_PUNISH, HUNT_SNARE, HUNT_STAND, HUNT_WAVES }));
const shipped = tunables(); // (the hunt code's own values, before any link is read)
const apply = (q: string) => applyHuntTrial(new URLSearchParams(q));
beforeEach(() => void apply(''));

it('no ?hunt= in the link: normal hearts and the hunt as shipped, with the forest\'s chain on at 1 pip', () => {
  const forest = { ...shipped, HUNT_SNARE: { ...shipped.HUNT_SNARE, on: true, damage: 1, rearm: 0 } };
  for (const q of ['', 'at=22,563&yaw=0&skip=3', 'level=journey&seed=2']) {
    expect(apply(q).startPips).toBeNull();
    expect(tunables()).toEqual(forest);
  }
});

it('?hunt=a is the default with 6 pips; ?hunt=b changes only the stand; no option afterwards restores it', () => {
  const base = tunables();
  expect(apply('hunt=a')).toEqual({ option: 'a', startPips: 6 });
  expect(tunables()).toEqual(base);
  expect(apply('hunt=b')).toEqual({ option: 'b', startPips: 6 });
  expect(tunables()).toEqual({ ...base, HUNT_STAND: { ...base.HUNT_STAND, after: 0 } });
  apply('');
  expect(tunables()).toEqual(base);
});

it('&trip= changes only the chain: 0 none, 1 the default, 2 two pips at most every 30 s', () => {
  const base = tunables();
  const chain = (over: object) => ({ ...base, HUNT_SNARE: { ...base.HUNT_SNARE, ...over } });
  apply('trip=0');
  expect(tunables()).toEqual(chain({ on: false }));
  apply('trip=1');
  expect(tunables()).toEqual(base);
  apply('hunt=a&trip=2');
  expect(tunables()).toEqual(chain({ damage: 2, rearm: 30 }));
});
