import { describe, expect, it } from 'vitest';
import { encounter } from './hints';

const player = { kind: 'player', hp: 4, pos: { x: 0, y: 1, z: 10 } } as const;
const enemy = { kind: 'ninja', hp: 2, pos: { x: 0, y: 1, z: 24 } } as const;
const hud = { lockOn: null, boss: null, player };

describe('first shuriken lesson', () => {
  it('does not teach at spawn, on empty terrain, or near a dead or vanished enemy', () => {
    expect(encounter({ ...hud, player: { ...player, presence: 0 } }, [enemy])).toBe(false);
    expect(encounter(hud, [player, { ...enemy, pos: { x: 50, y: 1, z: 10 } }])).toBe(false);
    expect(encounter(hud, [{ ...enemy, hp: 0 }, { ...enemy, presence: 0 }])).toBe(false);
  });
  it('recognizes a nearby enemy or explicit combat cues without requiring lock-on', () => {
    expect(encounter(hud, [player, enemy])).toBe(true);
    expect(encounter({ ...hud, affordances: ['throw'] })).toBe(true);
    expect(encounter({ ...hud, lockOn: enemy.pos })).toBe(true);
    expect(encounter({ ...hud, boss: { name: 'Boss', hp: 4, maxHp: 4 } })).toBe(true);
  });
});
