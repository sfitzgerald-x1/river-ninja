import { expect, it } from 'vitest';
import { charge, replay, spirit } from './wisp';

it('replays the Wisp from first materialization through the charge and release at 60 Hz', () => {
  const a = spirit(1);
  const start = 72 + 60;
  replay(a, 0);
  expect(a.presence).toBe(0);
  replay(a, start);
  expect(a.telegraph).toBe('rush');
  replay(a, start + 48);
  expect(a.anim).toBe('rush');
  expect(a.pos.z).toBe(-7);
  const plant = start + 48 + 27;
  expect(replay(a, plant + 5)).toBe(3);
  expect(a.animProgress).toBe(5 / 16);
  expect(a.pos.z).toBe(0);
  expect(replay(a, plant + 6)).toBe(4);
  replay(a, plant + 16);
  expect(a.anim).toBe('recover');
  replay(a, plant + 16 + 72 + 12);
  expect(a.anim).toBe('dissolve');
  expect(a.presence).toBe(0.5);
});

it('stages the harmless dash and stops 1.2 m short before the live cut', () => {
  const a = spirit(14);
  charge(a, 1);
  expect(a.telegraph).toBe('rush');
  expect(a.pos.z).toBe(-7);
  charge(a, 2);
  expect(a.anim).toBe('rush');
  expect(a.vel.z).toBeGreaterThan(13);
  expect(a.pos.z).toBeLessThan(0);
  charge(a, 3);
  expect(a.anim).toBe('attack');
  expect(a.vel.z).toBe(0);
  expect(a.pos.z).toBe(0);
  expect(a.animTime).toBeCloseTo(5 / 60);
  expect(a.telegraph).toBeUndefined();
});
