import { describe, expect, it } from 'vitest';
import type { Actor, NinjaClass } from '../../core/contract';
import { at, setup, spawn } from '../bandit/testkit';
import { makeHit } from '../shared/damage';
import { findBackstabTarget, isBackstabHit, isStealthAttempt, stealthResponse } from '../shared/perception';

const table: Record<NinjaClass, ReturnType<typeof stealthResponse>> = {
  blade: 'none', bandit: 'none', archer: 'none', phantom: 'none', wisp: 'none',
  heavy: 'backstab', berserker: 'backstab', lieutenant: 'backstab', wanderer: 'dodge', sorcerer: 'warp', sorceress: 'warp',
};

describe('stealth responses outside assassination', () => {
  const pair = () => setup([spawn(70, at(0, 0, 0), 0)], at(0, 0, -1.5));
  for (const cls of Object.keys(table) as NinjaClass[]) it(cls, () => {
    const w = pair(), t = w.enemies[0], p = w.player;
    const v = t.view();
    t.view = () => ({ ...v, ninjaClass: cls });
    p.sneaking = true;
    const swipe = makeHit(p, t, { kind: 'swipe', damage: 10, knockback: 0 });
    const drop = makeHit(p, t, { kind: 'drop', damage: 22, heavy: true, knockback: 0 });
    expect(stealthResponse(t)).toBe(table[cls]);
    expect(findBackstabTarget(w.ctx(), p)).toBe(table[cls] === 'backstab' ? t : null);
    expect(isBackstabHit(w.ctx(), t, swipe)).toBe(table[cls] === 'backstab');
    expect(isStealthAttempt(w.ctx(), t, drop)).toBe(table[cls] !== 'none');
    expect(isStealthAttempt(w.ctx(), t, { ...drop, heavy: false })).toBe(false);
    p.sneaking = false;
    expect(isBackstabHit(w.ctx(), t, swipe)).toBe(false);
    expect(isBackstabHit(w.ctx(), t, { ...swipe, heavy: true })).toBe(false);
    p.stealth = () => ({ phased: true, sneaking: false, hidden: true, noiseRadius: 0 });
    expect(isBackstabHit(w.ctx(), t, swipe)).toBe(table[cls] === 'backstab');
    t.awareness = () => 'alert';
    expect(isStealthAttempt(w.ctx(), t, drop)).toBe(false);
    expect(isBackstabHit(w.ctx(), t, swipe)).toBe(false);
    expect(findBackstabTarget(w.ctx(), p)).toBeNull();
  });
  it('boss kind and boss interface both win over a class that could otherwise be backstabbed', () => {
    const t = pair().enemies[0];
    const v = t.view();
    t.view = () => ({ ...v, ninjaClass: 'heavy' });
    expect(stealthResponse(Object.assign(t, { bossInfo: () => null }))).toBe('none');
    expect(stealthResponse({ kind: 'shogun' } as Actor)).toBe('none');
  });
});
