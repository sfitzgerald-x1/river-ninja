// The forest hunt's options from the link (dropped with huntTrial.ts and its hook in src/game/main.ts once the user picks).
import { expect, it } from 'vitest';
import { HUNT_PUNISH, HUNT_SNARE, HUNT_STAND, HUNT_WAVES } from './hunt';
import { applyHuntTrial } from './huntTrial';

const tunables = () => JSON.stringify({ HUNT_PUNISH, HUNT_SNARE, HUNT_STAND, HUNT_WAVES });

it('no ?hunt= in the link: the hunt as shipped and normal hearts', () => {
  const shipped = tunables();
  for (const q of ['', 'at=22,558&yaw=0&skip=3', 'level=journey&seed=2']) {
    expect(applyHuntTrial(new URLSearchParams(q)).startPips).toBeNull();
    expect(tunables()).toBe(shipped);
  }
});

it('?hunt=a is the hunt as shipped with 6 pips; ?hunt=b only drops the stand; back to no option restores it', () => {
  const shipped = tunables();
  expect(applyHuntTrial(new URLSearchParams('hunt=a'))).toEqual({ option: 'a', startPips: 6 });
  expect(tunables()).toBe(shipped);
  expect(applyHuntTrial(new URLSearchParams('hunt=b'))).toEqual({ option: 'b', startPips: 6 });
  expect(tunables()).toBe(shipped.replace(/"HUNT_STAND":\{"after":[\d.]+\}/, '"HUNT_STAND":{"after":0}'));
  expect(HUNT_STAND.after).toBe(0);
  applyHuntTrial(new URLSearchParams(''));
  expect(tunables()).toBe(shipped);
});
