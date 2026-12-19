import { describe, expect, it } from 'vitest';
import { encounter, tapPrompt } from './hints';

it('replaces desktop bindings with a single actionable touch prompt', () => {
  expect(tapPrompt({ prompt: '[F / Click] Strike the bell' })).toBe('Walk to the bell');
  expect(tapPrompt({ prompt: 'Shrine' })).toBe('Walk to the bell');
  expect(tapPrompt({ prompt: 'Left click — Assassinate' })).toBe('Tap — Assassinate');
  expect(tapPrompt({ prompt: 'Assassinate', affordances: ['plunge'] })).toBe('Tap — Plunge');
  expect(tapPrompt({ prompt: 'Click — Finish' })).toBeNull();
  expect(tapPrompt({ prompt: null, affordances: ['finish'] })).toBe('Tap — Finish');
  expect(tapPrompt({ prompt: null, affordances: ['attack', 'charge', 'fire'] })).toBeNull();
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
