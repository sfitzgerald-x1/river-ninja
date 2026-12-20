import { expect, it } from 'vitest';
import { at, setupReal } from '../../mechanics/ronin/testkit';
import { WispActor, WispCoven, type WispHost } from '../../mechanics/wisp';
import { charge, replay, spirit } from './wisp';

it('replays the Wisp from first materialization through the charge and release at 60 Hz', () => {
  const a = spirit(1);
  const start = 72 + 60;
  replay(a, 0);
  expect(a.presence).toBe(0);
  replay(a, start);
  expect(a.telegraph).toBe('rush');
  replay(a, start + 29);
  expect(a.anim).toBe('windup');
  expect(a.animTime).toBeCloseTo(29 / 60);
  replay(a, start + 30);
  expect(a.anim).toBe('rush');
  expect(a.pos.z).toBeCloseTo(-7.2);
  const plant = start + 30 + 27;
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
  expect(a.pos.z).toBeCloseTo(-7.2);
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

it('matches the live 7.2 m Wisp lane, including its swipe tick, with two spirits sharing a charge claim', () => {
  const w = setupReal([], at(0, 0, 1.2));
  const host: WispHost = {
    id: 990,
    alive: () => true,
    wispQuiet: () => false,
    plannedCuts: () => [],
    wispInCourt: () => true,
    wispSquad: () => null,
  };
  const coven = new WispCoven(host);
  const a = new WispActor(991, host, at(0, 0, -7.2), coven, null, w.player.pos);
  const b = new WispActor(992, host, at(8, 0, 1.2), coven, null, w.player.pos);
  w.sim.add(a);
  w.sim.add(b);
  const pose = spirit(a.id);
  for (let i = 0; i < 100 && !a.charging(); i++) w.step();
  const playerHealth = w.player.hp();
  for (let tick = 0; tick < 30 + 27 + 16 + 72; tick++) {
    if (tick) w.step();
    const v = a.view();
    replay(pose, 72 + 60 + tick);
    expect(v.anim, `tick ${tick}`).toBe(pose.anim);
    expect(v.animProgress).toBeCloseTo(pose.animProgress, 6);
    expect(v.pos.z).toBeCloseTo(pose.pos.z, 6);
    expect(a.charging() && b.charging()).toBe(false);
    if (tick < 62) expect(w.player.hp()).toBe(playerHealth);
    if (tick === 62) {
      expect(w.events('swipe', (e) => e.ownerId === a.id)).toHaveLength(1);
      expect(v.animProgress).toBe(5 / 16);
    }
  }
  expect(b.stats.charges).toBe(1);
});
