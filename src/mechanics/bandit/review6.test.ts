// K4 — the confirmation of K3 (027e6aa): late vault retargets. A vault is ONE arc on its own clock; the original
// touchdown is immutable (an alternate lies within 1.5 m / 0.4 m of it); at most one retarget; every executed step is
// validated against current solids and living bodies (the player where he is NOW); a failed step after the retarget, or
// no alternate, calls the vault off at once. Repros on flat ground: a standard 0.65 s vault from (0, 2.6, 0) to the origin.
import { describe, expect, it, vi } from 'vitest';
import type { Action } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { boxesOverlap, dist3, distXZ, type Vec3 } from '../../core/math';
import { VAULT_ALT_DY, VAULT_ALT_RADIUS, VAULT_MIN_ARC, type BanditActor } from './bandit';
import { vaultPoint } from './common';
import { KING_AI } from './king';
import { at, flatLevel, setupReal, spawn } from './kingkit';

// CI timing (shared, loaded runners): every test in this file gets an explicit 30 s budget — ≥ 6 × the slowest local wall
// time in the bandit suite (2.6 s) — instead of vitest's 5 s default; tests that set their own budget keep it
vi.setConfig({ testTimeout: 30_000 });

const DT = FIXED_DT;
const LAND = at(0, 0, 0);

/** The fastest a body moves along an arc (m/s): sampled finely. */
function arcSpeed(a: { from: Vec3; to: Vec3; len: number; lift: number }): number {
  let top = 0;
  const n = 400;
  for (let k = 0; k < n; k++) top = Math.max(top, dist3(vaultPoint(a.from, a.to, k / n, a.lift), vaultPoint(a.from, a.to, (k + 1) / n, a.lift)) / (a.len / n));
  return top;
}

interface Outcome {
  overlapFrames: number;
  landed: Vec3 | null;
  aborted: boolean;
  worstStepRatio: number; // per-tick displacement / (arc speed × dt); must stay ≤ 1.2
  retargets: number;
}

/** A vault toward LAND while the real player runs `input` (from `playerAt`). */
function vaultUnder(playerAt: Vec3, input: (i: number) => ReturnType<typeof scriptedInput>): Outcome {
  const w = setupReal([spawn(601, at(0, 0, 20), Math.PI, { groupId: 61 })], playerAt, flatLevel(), 0, { henchmen: false });
  w.run(0.05);
  const b = w.bandits()[0] as BanditActor;
  b.vaultIn(w.ctx(), at(LAND.x, LAND.y + KING_AI.vaultHeight, LAND.z), LAND, KING_AI.vaultTime, w.player.pos);
  const out: Outcome = { overlapFrames: 0, landed: null, aborted: false, worstStepRatio: 0, retargets: 0 };
  let wasVault = true;
  let prevArc = b.vaultArc();
  for (let i = 0; i < Math.round(1.5 / DT); i++) {
    const before = { ...b.pos };
    w.step(input(i));
    const arc = b.vaultArc();
    const v = b.view().anim;
    if (b.alive() && (v === 'vault' || wasVault)) {
      if (boxesOverlap(b.bounds(), w.player.bounds())) out.overlapFrames++;
      // the step moved along an accepted arc (the one before the step, or a retarget's new one): no snap
      const speeds = [prevArc, arc].filter((x): x is NonNullable<typeof x> => !!x).map(arcSpeed);
      if (speeds.length) out.worstStepRatio = Math.max(out.worstStepRatio, dist3(before, b.pos) / (Math.max(...speeds) * DT));
      if (arc?.retargeted && !prevArc?.retargeted) out.retargets++;
      if (v !== 'vault' && wasVault) out.landed = { ...b.pos };
    }
    if (b.wasVaultAborted()) out.aborted = true;
    wasVault = v === 'vault' && b.alive();
    prevArc = arc;
    if (!b.alive() || (!wasVault && out.landed)) break;
  }
  return out;
}
const sprintNorth = (i: number) => scriptedInput(['forward', 'sprint'] as Action[], [], [], 0);
void sprintNorth;

describe('K4: late vault retargets never overlap the player and never snap', () => {
  const check = (o: Outcome) => {
    expect(o.overlapFrames).toBe(0);
    expect(o.retargets).toBeLessThanOrEqual(1);
    expect(o.worstStepRatio).toBeLessThanOrEqual(1.2);
    if (o.landed) {
      expect(distXZ(o.landed, LAND)).toBeLessThanOrEqual(VAULT_ALT_RADIUS + 1e-6);
      expect(Math.abs(o.landed.y - LAND.y)).toBeLessThanOrEqual(VAULT_ALT_DY + 1e-6);
    } else expect(o.aborted).toBe(true);
  };

  it('repro (a): the real player starts at (0, 0, −6.15) and sprints straight at the landing — 0 overlap frames; touchdown ≤ 1.5 m from the original or a call-off; no snap', () => {
    const o = vaultUnder(at(0, 0, -6.15), () => scriptedInput(['forward', 'sprint'] as Action[], [], [], 0));
    console.log('[k4] (a)', JSON.stringify(o));
    check(o);
  });

  it('repro (b): the same sprint from z = −3 — no walking the touchdown away (≤ 1.5 m from the original), at most one retarget, no snap on the last tick', () => {
    const o = vaultUnder(at(0, 0, -3), () => scriptedInput(['forward', 'sprint'] as Action[], [], [], 0));
    console.log('[k4] (b)', JSON.stringify(o));
    check(o);
  });

  it('a sweep of sprint starts from z −8 … −1 (and a stand on the landing): every one is clean', () => {
    for (let z = -8; z <= -1; z += 0.35) check(vaultUnder(at(0, 0, z), () => scriptedInput(['forward', 'sprint'] as Action[], [], [], 0)));
    check(vaultUnder(at(0, 0, 0), () => scriptedInput([], [], [], 0)));
  });

  it('a player sprinting THROUGH the landing and out again early in the hop: the vault completes — on the original spot or one alternate', () => {
    const o = vaultUnder(at(0, 0, -0.6), () => scriptedInput(['forward', 'sprint'] as Action[], [], [], 0));
    console.log('[k4] through', JSON.stringify(o));
    check(o);
    expect(o.landed).not.toBeNull();
  });

  it(`a retarget's glide is never shorter than ${VAULT_MIN_ARC} s`, () => {
    const w = setupReal([spawn(602, at(0, 0, 20), Math.PI, { groupId: 62 })], at(0, 0, -2), flatLevel(), 0, { henchmen: false });
    w.run(0.05);
    const b = w.bandits()[0] as BanditActor;
    b.vaultIn(w.ctx(), at(0, KING_AI.vaultHeight, 0), LAND, KING_AI.vaultTime, w.player.pos);
    let minLen = Infinity;
    for (let i = 0; i < 90 && b.alive() && b.view().anim === 'vault'; i++) {
      w.step(scriptedInput(['forward', 'sprint'] as Action[], [], [], 0));
      const a = b.vaultArc();
      if (a?.retargeted && a.t <= DT + 1e-9) minLen = Math.min(minLen, a.len);
    }
    if (minLen < Infinity) expect(minLen).toBeGreaterThanOrEqual(VAULT_MIN_ARC - 1e-9);
  });
});
