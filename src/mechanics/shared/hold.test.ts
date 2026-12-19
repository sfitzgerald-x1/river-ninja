// bossHoldsAlliesAt: a fort's allies (its post archers) hold while the fort's engaged boss is in a punish window.
import { describe, expect, it } from 'vitest';
import type { Actor } from '../../core/contract';
import { bossHoldsAlliesAt } from './enemy';

function boss(o: { fortId: number; engaged: boolean; holds?: boolean; alive?: boolean; noRule?: boolean }): Actor {
  const a: Record<string, unknown> = {
    id: 1, kind: 'shogun', faction: 'enemy', pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0,
    alive: () => o.alive !== false,
    notice: () => {},
    bossInfo: () => ({ name: 'King', fortId: o.fortId, engaged: o.engaged, phase: 1 as const }),
  };
  if (!o.noRule) a.holdsAllies = () => o.holds === true;
  return a as unknown as Actor;
}
const grunt = { id: 2, kind: 'ninja', faction: 'enemy', alive: () => true, notice: () => {} } as unknown as Actor;
const held = (actors: Actor[], fortId: number) => bossHoldsAlliesAt({ actors } as never, fortId);

describe('bossHoldsAlliesAt', () => {
  it('is true only for a living, engaged boss of THAT fort that reports a hold', () => {
    expect(held([grunt, boss({ fortId: 1, engaged: true, holds: true })], 1)).toBe(true);
    expect(held([boss({ fortId: 1, engaged: true, holds: false })], 1)).toBe(false); // no punish window
    expect(held([boss({ fortId: 1, engaged: false, holds: true })], 1)).toBe(false); // waiting at its post
    expect(held([boss({ fortId: 1, engaged: true, holds: true, alive: false })], 1)).toBe(false); // dead
    expect(held([boss({ fortId: 2, engaged: true, holds: true })], 1)).toBe(false); // another fort's boss
  });
  it('a boss without a hold rule never holds anyone; no boss, no hold', () => {
    expect(held([boss({ fortId: 1, engaged: true, noRule: true })], 1)).toBe(false);
    expect(held([grunt], 1)).toBe(false);
    expect(held([], 1)).toBe(false);
  });
});
