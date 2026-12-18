// K6 SHOULD — a vaulter is not in the world yet: attacks pass through it silently (EVADED: no deflect, no impact) and it
// has no body contact (shared separation ignores it both ways); its own swept-body and landing checks still apply.
import { describe, expect, it, vi } from 'vitest';
import { distXZ } from '../../core/math';
import { createCombatKit } from '../combat';
import { deliverHit, makeHit } from '../shared/damage';
import { throwShuriken } from '../shared/enemy';
import type { BanditActor } from './bandit';
import { KING_AI } from './king';
import { at, flatLevel, setup, setupReal, spawn } from './kingkit';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

function freshVaulter(real = false) {
  const w = (real ? setupReal : setup)([spawn(701, at(0, 0, 20), Math.PI, { groupId: 72 })], at(0, 0, -6), flatLevel(), 0, { henchmen: false });
  w.run(0.05);
  const b = w.bandits()[0] as BanditActor;
  b.vaultIn(w.ctx(), at(0, KING_AI.vaultHeight, 0), at(0, 0, 0), KING_AI.vaultTime, w.player.pos);
  return { w, b };
}

describe('K6: a vaulter rejects damage silently and has no body contact', () => {
  it('a swipe at a fresh vaulter is EVADED: no damage, no deflect', () => {
    const { w, b } = freshVaulter();
    const r = deliverHit(w.ctx(), b, makeHit(w.player, b, { kind: 'swipe', damage: 10, knockback: 3 }));
    expect(r.applied).toBe(false);
    expect(r.evaded).toBe(true);
    expect(w.events('deflect')).toHaveLength(0);
    expect(w.events('hit', (e) => e.targetId === b.id)).toHaveLength(0);
  });

  it('a REAL shuriken (the combat kit) thrown through a fresh vaulter flies on: no deflect, no impact on it, no hit', () => {
    const { w, b } = freshVaulter(true);
    const kit = createCombatKit();
    const y = b.pos.y + 0.9; // level with its body in the hop
    const p = throwShuriken(w.ctx(), kit.shuriken, { ownerId: w.player.id, faction: 'player', pos: at(4, y, 0), vel: at(-30, 0, 0), damage: 5, hitKind: 'shuriken', gravity: 0, life: 1 });
    for (let i = 0; i < 20; i++) w.step();
    expect(w.events('deflect')).toHaveLength(0);
    expect(w.events('projectileImpact', (e) => e.projectileId === p.id && e.onEntity === true)).toHaveLength(0);
    expect(w.events('hit', (e) => e.targetId === b.id)).toHaveLength(0);
    expect(p.view().pos.x).toBeLessThan(-1); // it went on through
  });

  it('noBodyContact while vaulting (a player 0.40 m beside a fresh vaulter is not shoved); contact returns on landing', () => {
    const { w, b } = freshVaulter();
    expect(b.noBodyContact).toBe(true);
    Object.assign(w.player.pos, at(0.4, 0, 0)); // 0.40 m beside its landing column
    Object.assign(b.pos, at(0, 0.2, 0)); // low in the hop: bodies overlap in height
    const p0 = { ...w.player.pos };
    w.step();
    expect(distXZ(w.player.pos, p0)).toBeLessThan(0.01);
    w.run(KING_AI.vaultTime + 0.5);
    if (b.alive() && b.view().anim !== 'vault') expect(b.noBodyContact).toBe(false);
  });
});
