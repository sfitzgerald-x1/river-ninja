import { describe, expect, it } from 'vitest';
import type { Pickup } from '../core/contract';
import { Pickups } from './pickups';

function fakePlayer(hp: number, max = 5, alive = true) {
  const s = { hp };
  return {
    id: 1,
    pos: { x: 0, y: 0, z: 0 },
    alive: () => alive,
    hp: () => s.hp,
    heal(pips: number) {
      if (!alive) return 0;
      const before = s.hp;
      s.hp = Math.min(max, s.hp + pips);
      return s.hp - before;
    },
    s,
  } as unknown as Parameters<Pickups['step']>[0] & { s: { hp: number } };
}
function sink() {
  const got: { type: string; payload: unknown }[] = [];
  return { got, emit: (type: string, payload: unknown) => got.push({ type, payload }) } as unknown as {
    got: { type: string; payload: unknown }[];
    emit: Parameters<Pickups['step']>[1]['emit'];
  };
}
const cache: Pickup = { id: 7, pos: { x: 0.6, y: 0.2, z: 0.3 }, kind: 'pip' };

describe('ink-cache pickups (Level.pickups rule)', () => {
  it('a hurt player touching a cache heals one pip; the cache is spent and `pickup` is emitted once', () => {
    const pk = new Pickups([cache]);
    const p = fakePlayer(3);
    const ev = sink();
    expect(pk.step(p, ev)).toBe(1);
    expect(p.s.hp).toBe(4);
    expect(pk.isSpent(7)).toBe(true);
    expect(ev.got).toEqual([{ type: 'pickup', payload: { id: 7, pos: cache.pos, kind: 'pip' } }]);
    expect(pk.step(p, ev)).toBe(0); // spent: never again
    expect(p.s.hp).toBe(4);
    expect(ev.got.length).toBe(1);
  });
  it('at full HP nothing happens and the cache stays available', () => {
    const pk = new Pickups([cache]);
    const p = fakePlayer(5);
    const ev = sink();
    expect(pk.step(p, ev)).toBe(0);
    expect(pk.isSpent(7)).toBe(false);
    expect(ev.got.length).toBe(0);
    p.s.hp = 2; // later, hurt: it now heals
    expect(pk.step(p, ev)).toBe(1);
    expect(p.s.hp).toBe(3);
  });
  it('out of reach (horizontally or vertically) or dead: nothing happens', () => {
    const far = new Pickups([{ ...cache, pos: { x: 1.2, y: 0, z: 0 } }]);
    const high = new Pickups([{ ...cache, pos: { x: 0, y: 2.5, z: 0 } }]);
    const ev = sink();
    expect(far.step(fakePlayer(1), ev)).toBe(0);
    expect(high.step(fakePlayer(1), ev)).toBe(0);
    expect(new Pickups([cache]).step(fakePlayer(1, 5, false), ev)).toBe(0);
    expect(ev.got.length).toBe(0);
  });
  it('two caches touched in one step at 1 HP short of full: only one is spent', () => {
    const pk = new Pickups([cache, { ...cache, id: 8 }]);
    const p = fakePlayer(4);
    const ev = sink();
    expect(pk.step(p, ev)).toBe(1);
    expect(pk.isSpent(7)).toBe(true);
    expect(pk.isSpent(8)).toBe(false);
  });
});
