// buildHudView: a two-stage boss's `bossInfo().stage` reaches the HUD as `HudView.boss.stage`, with `hp` / `maxHp` the
// CURRENT stage's pool; a single-stage boss publishes no `stage` at all (the HUD then draws one bar).
import { describe, expect, it } from 'vitest';
import type { Actor } from '../../core/contract';
import { buildHudView } from './enemy';

function boss(o: { stage?: 1 | 2; hp: number; maxHp: number; engaged?: boolean; alive?: boolean }): Actor {
  return {
    id: 7, kind: 'shogun', faction: 'enemy', pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0,
    alive: () => o.alive !== false,
    notice: () => {},
    hp: () => o.hp,
    maxHp: () => o.maxHp,
    bossInfo: () => ({ name: 'The Shogun', fortId: 4, engaged: o.engaged !== false, phase: 1 as const, boss: 'shogun' as const, ...(o.stage ? { stage: o.stage } : {}) }),
  } as unknown as Actor;
}

describe('buildHudView: a boss stage', () => {
  it('passes stage 1, then stage 2, with the current pool as hp / maxHp', () => {
    expect(buildHudView([boss({ stage: 1, hp: 200, maxHp: 340 })], null).boss).toEqual({ name: 'The Shogun', hp: 200, maxHp: 340, id: 'shogun', stage: 1 });
    expect(buildHudView([boss({ stage: 2, hp: 440, maxHp: 440 })], null).boss).toEqual({ name: 'The Shogun', hp: 440, maxHp: 440, id: 'shogun', stage: 2 });
  });
  it('omits the field for a single-stage boss (no `stage` key at all)', () => {
    const b = buildHudView([boss({ hp: 300, maxHp: 330 })], null).boss;
    expect(b).toEqual({ name: 'The Shogun', hp: 300, maxHp: 330, id: 'shogun' });
    expect(b && 'stage' in b).toBe(false);
  });
  it('shows no boss bar for a boss that is not engaged or not alive, staged or not', () => {
    expect(buildHudView([boss({ stage: 2, hp: 10, maxHp: 440, engaged: false })], null).boss).toBeNull();
    expect(buildHudView([boss({ stage: 2, hp: 0, maxHp: 440, alive: false })], null).boss).toBeNull();
  });
});
