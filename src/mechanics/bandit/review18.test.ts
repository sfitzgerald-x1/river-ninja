// B-REACH — the grunt's swing hits only where its cleaver goes: Characters measured the rendered blade's tip at a peak
// 1.49–1.61 m from the grunt's centre, so the wedge's radius is BANDIT.swing.bladeReach (1.6 m) from its centre and the
// target's own body adds its radius (≈ 1.95 m centre to centre on the player) — no longer 2.3 m + the radius.
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { BANDIT } from '../shared/tuning';
import { at, flatLevel, setup, spawn } from './testkit';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

const DT = FIXED_DT;

/** A grunt pinned where it stands (no wind-up shuffle) swinging at a player `d` m away, centre to centre. */
function swingAt(d: number): boolean {
  const w = setup([spawn(301, at(0, 0, d), Math.PI)], at(0, 0, 0), flatLevel(), 0);
  w.step();
  const b = w.bandits()[0];
  b.notice(w.ctx(), w.player.pos, 'group');
  // the grunt winds up from where it stands and stays there (no shuffle): pin it
  const pinned = { ...b.pos };
  expect(b.debugStartSwing(w.ctx())).toBe(true);
  for (let i = 0; i < Math.round(1.0 / DT); i++) {
    Object.assign(b.pos, pinned);
    Object.assign(w.player.pos, at(0, 0, 0));
    w.step();
  }
  return w.events('hit', (e) => e.attackerId === b.id && e.targetId === w.player.id).length > 0;
}

describe('B-REACH: the grunt\'s blade reach', () => {
  it(`its wedge radius is the blade (${BANDIT.swing.bladeReach} m) from its centre`, () => {
    const w = setup([spawn(301, at(0, 0, 3), Math.PI)], at(0, 0, 0), flatLevel(), 0);
    w.step();
    expect(w.bandits()[0].wedge().radius).toBe(BANDIT.swing.bladeReach);
  });
  it('a planted swing hits the player at 1.90 m centre to centre (the blade + his body) and misses him at 2.05 m and 2.30 m (where the old 2.3 m wedge hit)', () => {
    const near = swingAt(1.9);
    const edge = swingAt(2.05);
    const old = swingAt(2.3);
    console.log(`[b-reach] planted swing: 1.90 m ${near ? 'HIT' : 'miss'}, 2.05 m ${edge ? 'HIT' : 'miss'}, 2.30 m ${old ? 'HIT' : 'miss'}`);
    expect(near).toBe(true);
    expect(edge).toBe(false);
    expect(old).toBe(false);
  });
});
