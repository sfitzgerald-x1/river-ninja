import { describe, expect, it } from 'vitest';
import { encounter, swordFace } from './hints';
import { faces } from './ink';

it('labels a backstab on the ground or from above without stealing a charged release', () => {
  expect(faces.backstab.label).toBe('Backstab');
  expect(swordFace({ prompt: null, affordances: ['backstab'] })).toBe('backstab');
  for (const drop of ['plunge', 'dropAttack'] as const) {
    expect(swordFace({ prompt: null, affordances: [drop, 'backstab'] })).toBe('backstab');
  }
  for (const chargeStage of ['heavy', 'spin'] as const) {
    expect(swordFace({ prompt: null, affordances: ['backstab'], chargeStage })).toBe(chargeStage);
  }
});

it('shows the live action, including plunge over the generic assassination prompt', () => {
  expect(swordFace({ prompt: 'Assassinate' })).toBe('assassinate');
  expect(swordFace({ prompt: 'Assassinate', affordances: ['plunge'] })).toBe('plunge');
  expect(swordFace({ prompt: null, affordances: ['dropAttack'] })).toBe('plunge');
  expect(swordFace({ prompt: 'Click — Finish' })).toBe('attack');
  expect(swordFace({ prompt: null, affordances: ['finish'] })).toBe('finish');
  expect(swordFace({ prompt: null, affordances: ['attack', 'charge', 'fire'] })).toBe('attack');
  for (const chargeStage of ['heavy', 'spin'] as const) {
    expect(swordFace({ prompt: null, affordances: ['finish'], chargeStage })).toBe(chargeStage);
  }
});

const player = { kind: 'player', hp: 4, pos: { x: 0, y: 1, z: 10 } } as const;
const enemy = { kind: 'ninja', hp: 2, pos: { x: 0, y: 1, z: 24 } } as const;
const hud = { lockOn: null, boss: null, player };

describe('first combat lessons', () => {
  it('does not teach at spawn, on empty terrain, or near a dead or vanished enemy', () => {
    expect(encounter({ ...hud, player: { ...player, presence: 0 } }, [enemy])).toBeNull();
    expect(encounter(hud, [player, { ...enemy, pos: { x: 50, y: 1, z: 10 } }])).toBeNull();
    expect(encounter(hud, [{ ...enemy, hp: 0 }, { ...enemy, presence: 0 }])).toBeNull();
  });
  it('prioritizes a nearby heavy samurai even in a mixed squad, but not a boss or a distant guard', () => {
    const heavy = { ...enemy, ninjaClass: 'heavy' } as const;
    expect(encounter({ ...hud, lockOn: enemy.pos }, [enemy, heavy])).toBe('heavy');
    expect(encounter(hud, [{ ...heavy, kind: 'shogun' }])).toBe('throw');
    expect(encounter(hud, [{ ...heavy, hp: 0 }, { ...heavy, pos: { x: 30, y: 1, z: 24 } }])).toBeNull();
  });
  it('still recognizes the same guard for throws once Heavy has been taught', () => {
    const guards = [{ ...enemy, ninjaClass: 'heavy' }] as const;
    expect(encounter(hud, guards, true)).toBe('heavy');
    expect(encounter(hud, guards, false)).toBe('throw');
    expect(encounter({ ...hud, affordances: ['throw'] }, guards, false)).toBe('throw');
  });
  it('recognizes a nearby enemy or explicit combat cues without requiring lock-on', () => {
    expect(encounter(hud, [player, enemy])).toBe('throw');
    expect(encounter({ ...hud, affordances: ['throw'] })).toBe('throw');
    expect(encounter({ ...hud, lockOn: enemy.pos })).toBe('throw');
    expect(encounter({ ...hud, boss: { name: 'Boss', hp: 4, maxHp: 4 } })).toBe('throw');
  });
});
