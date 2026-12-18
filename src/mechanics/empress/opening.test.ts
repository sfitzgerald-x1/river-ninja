// The guards-hold VARIANT's hook (default off): inOpening() — alive and open for damage (her landing recovery, the
// broken-cast stun, a poise-break stagger, her two-cut recovery). Off: always false, so nothing changes until ruled.
import { describe, expect, it } from 'vitest';
import { deliverHit, makeHit } from '../shared/damage';
import { EMPRESS_AI } from './empress';
import { court } from './testkit';

describe('inOpening() (the guards-hold variant hook)', () => {
  it('off (the default): always false — through a cast, its landing recovery and a broken-cast stun', () => {
    expect(EMPRESS_AI.holdGuardsInOpening).toBe(false);
    const w = court({ heavies: false, playerAt: { x: 0, y: 0, z: -1 } });
    w.empress.force = 'fan';
    w.step();
    w.engage();
    let anyTrue = false;
    for (let i = 0; i < 600; i++) {
      w.step();
      (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
      anyTrue ||= w.empress.inOpening();
    }
    expect(anyTrue).toBe(false);
  });
  it('on: true exactly in her openings (landing recovery; the broken-cast stun), false while she casts or moves', () => {
    (EMPRESS_AI as { holdGuardsInOpening: boolean }).holdGuardsInOpening = true;
    try {
      const w = court({ heavies: false, playerAt: { x: 0, y: 0, z: -1 } });
      w.empress.force = 'fan';
      w.step();
      w.engage();
      const seen = new Map<string, boolean>();
      let broke = false;
      for (let i = 0; i < 900; i++) {
        const act = w.empress.debug().act as string;
        if (!broke && act === 'charge' && seen.has('recover')) {
          broke = true;
          deliverHit(w.ctx(), w.empress, makeHit(w.player, w.empress, { kind: 'drop', heavy: true, damage: 5, poiseDamage: 0, knockback: 0 }));
        }
        w.step();
        (w.player as unknown as { health: { heal(n: number): void } }).health.heal(5);
        const a = w.empress.debug().act as string;
        const o = w.empress.inOpening();
        if (!seen.has(a) || seen.get(a) !== o) seen.set(a, o);
      }
      console.log(`inOpening by act: ${JSON.stringify(Object.fromEntries(seen))}`);
      expect(seen.get('recover')).toBe(true);
      expect(seen.get('drop')).toBe(true);
      for (const a of ['move', 'rise', 'charge', 'cast', 'descend']) if (seen.has(a)) expect(seen.get(a)).toBe(false);
    } finally {
      (EMPRESS_AI as { holdGuardsInOpening: boolean }).holdGuardsInOpening = false;
    }
  });
});
