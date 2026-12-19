// K8b — CONTACT REACH: the flurry's damage follows the blades (Characters measured 1.67–1.79 m from his centre):
// BANDIT_KING.flurry.range 1.9 m (blade + grace; set here in memory until the shared diff lands). He gets the hits back
// with FOOTWORK: a front-loaded step-in during the tell and each re-tell (≤ 1.2 m per swing), PLANTED for the swing,
// never closer than body contact, and along his courtyard's edge toward a player just past it.
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { distXZ } from '../../core/math';
import { kingSpawn } from './arena';
import { ascentCampLevel } from './ascent';
import { KING_AI, KING_TEST } from './king';
import { at, flatLevel, setup } from './kingkit';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

const DT = FIXED_DT;

describe('K8b: the flurry at blade reach, with footwork', () => {
  it('from 3.4 m: he steps in during the tell (≤ flurryStepIn per swing), is PLANTED in every swing\'s active frames, never inside body contact — and the standing player is hit', () => {
    const w = setup([{ id: 900, kind: 'shogun', boss: 'banditKing', pos: at(0, 0, 3.4), yaw: Math.PI, groupId: 9 }], at(0, 0, 0), flatLevel(), 0, { henchmen: false });
    w.run(0.05);
    const k = w.king();
    expect(k.debugStartAttack('flurry', w.ctx())).toBe(true);
    let prev = { ...k.pos };
    let slideInSwing = 0;
    let minD = Infinity;
    let stepped = 0;
    for (let i = 0; i < Math.round((0.5 + 3 * 0.42 + 0.3) / DT); i++) {
      w.step();
      const moved = distXZ(prev, k.pos);
      if (k.currentState() === 'swing') slideInSwing = Math.max(slideInSwing, moved);
      if (k.currentState() === 'tell' || k.currentState() === 'retell') stepped += moved;
      minD = Math.min(minD, distXZ(k.pos, w.player.pos));
      prev = { ...k.pos };
    }
    const hits = w.events('hit', (e) => e.attackerId === k.id && e.targetId === w.player.id).length;
    console.log(`[k8b] from 3.4 m: stepped ${stepped.toFixed(2)} m in the tells, max slide in a swing ${slideInSwing.toFixed(3)} m, closest ${minD.toFixed(2)} m, ${hits} hits`);
    expect(slideInSwing).toBeLessThan(0.05); // (body separation only — the K8a slide was 0.7 m in 0.1 s, ≈ 0.12 m a tick)
    expect(minD).toBeGreaterThanOrEqual(KING_AI.flurryContact - 0.05);
    expect(stepped).toBeLessThanOrEqual(3 * KING_AI.flurryStepIn + 0.05);
    expect(hits).toBeGreaterThanOrEqual(1);
  });

  it('a player on the bank\'s lip just past his courtyard (14.8, 0, 1.8): he closes ALONG the edge and the flurry lands', () => {
    const w = setup([{ ...kingSpawn(), pos: at(13.6, 0, 3.9), yaw: Math.PI }], at(14.8, 0, 1.8), ascentCampLevel(), 0, { henchmen: false });
    w.run(0.05);
    const k = w.king();
    expect(k.debugStartAttack('flurry', w.ctx())).toBe(true);
    w.run(0.5 + 3 * 0.42 + 0.3, undefined, () => {
      Object.assign(w.player.pos, at(14.8, 0, 1.8));
    });
    const hits = w.events('hit', (e) => e.attackerId === k.id && e.targetId === w.player.id).length;
    // (the open camp: a target outside his courtyard is closed on directly — he may step past its line; the camp before
    // the ruling kept him inside it: KING_TEST.legacyCamp)
    if (KING_TEST.legacyCamp) expect(k.pos.x).toBeLessThanOrEqual(14.4 - 0.8 + 0.01); // never over his courtyard's line
    expect(hits).toBeGreaterThanOrEqual(1);
  });
});
