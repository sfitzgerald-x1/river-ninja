// The forest bench's no-idle meter (the Mechanics Lead's ruling): the gap from the END of one bounded attempt (start →
// strike → end of recovery, credited while its timer advances) to the START of the next; ≤ 3.0 s while two or more members
// live, ≤ its own cooldown + 1.5 s for the last. Sol's false passes (rounds 2 and 3) stay pinned as NEGATIVE cases.
import { describe, expect, it } from 'vitest';
import { GROUP_BOUND, IdleMeter, LONE_GRACE, type IdleEvent, type IdleMember } from './idlemeter';

const DT = 1 / 60;
const N = (s: number) => Math.round(s / DT);
type Frame = { living: IdleMember[]; events?: IdleEvent[] };
const mem = (id: number, seq = 'none', seqT = 0, cooldown = 0, sees = true): IdleMember => ({ id, seq, seqT, cooldown, sees });

function run(frames: (i: number) => Frame, s: number, grounded = true): IdleMeter {
  const m = new IdleMeter();
  for (let i = 0; i <= N(s); i++) {
    const f = frames(i);
    m.frame(i * DT, f.living, grounded, f.events ?? []);
  }
  return m;
}

/** A lone member's ordinary cycle from frame 0: strike, a `recover`-second recovery (its timer advancing), then a
 *  `cooldown`-second cooldown, then `blocked` seconds of being hit as it could start (no event), then its next start. */
function loneCycle(recover: number, cooldown: number, blocked: number) {
  return (i: number): Frame => {
    const t = i * DT;
    const cycle = recover + cooldown + blocked;
    const k = t % cycle;
    const events: IdleEvent[] = Math.abs(k) < DT / 2 ? [{ kind: i === 0 ? 'strike' : 'start', actorId: 1 }] : [];
    if (k < recover) return { living: [mem(1, 'recover', k, 0)], events };
    return { living: [mem(1, 'none', 0, Math.max(0, cooldown - (k - recover)))], events };
  };
}

describe('the forest bench idle meter: end of one attempt → start of the next, by group size', () => {
  it('two members alternating tells every 2 s: the group gap ≤ 3.0 s', () => {
    const m = run((i) => ({ living: [mem(1), mem(2)], events: i > 0 && i % N(2) === 0 ? [{ kind: 'tell', actorId: i % N(4) === 0 ? 1 : 2 }] : [] }), 15);
    expect(m.maxGroup).toBeLessThanOrEqual(GROUP_BOUND);
  });

  it('the forest bench, seed 5 — F5’s last member #2314, interrupted at each vanish by the player’s hit: attempts every ≤ 2.6 s → within its bound', () => {
    // (cooldown 2.6 s, its vanish begins, the fighter staggers it out of the vanish, the full cooldown again; no recovery)
    const m = run((i) => ({ living: [mem(1, 'none', 0, 2.6 - ((i * DT) % 2.6))], events: i > 0 && i % N(2.6) === 0 ? [{ kind: 'start', actorId: 1 }] : [] }), 15);
    expect(m.loneExcess).toBeLessThanOrEqual(0);
  });

  it('the forest bench, seed 6 — F4’s last member #2310: strike, 1.1 s recovery, 2.59 s cooldown, hit by the player as it could start (~1.1 s) → 3.69 s gap, within its own cooldown + 1.5 s', () => {
    const m = run(loneCycle(1.1, 2.59, 1.1), 15);
    expect(m.maxLone).toBeGreaterThan(3.0); // (a lone phantom's rhythm exceeds the group bound — and that is allowed)
    expect(m.loneExcess).toBeLessThanOrEqual(0);
    expect(m.maxLone).toBeLessThanOrEqual(2.59 + LONE_GRACE + 1e-6);
  });

  it('NEGATIVE (Sol r2, 1): a recovery FROZEN 6 s (timer held at 0), two members, in sight, player standing → gap > 3 s', () => {
    expect(run(() => ({ living: [mem(1, 'recover', 0), mem(2)] }), 6).maxGroup).toBeGreaterThan(5.9);
  });

  it('NEGATIVE (Sol r2, 2): progress events of a NON-member every 2 s do not count for the measured group → gap > 3 s', () => {
    const m = run((i) => ({ living: [mem(1), mem(2)], events: i % N(2) === 0 ? [{ kind: 'tell', actorId: 999 }] : [] }), 15);
    expect(m.maxGroup).toBeGreaterThan(14);
  });

  it('NEGATIVE (Sol r3, 1): PHASE CHURN (vanish ↔ gone at timer 0 for 10 s) is not progress → gap > 3 s', () => {
    expect(run((i) => ({ living: [mem(1, i % 2 ? 'vanish' : 'gone', 0), mem(2)] }), 10).maxGroup).toBeGreaterThan(9.9);
  });

  it('NEGATIVE (Sol r3, 2): a LIMBO retrying its rest spot for 10 s (its timer advancing, never leaving) is not progress → gap > 3 s', () => {
    expect(run((i) => ({ living: [mem(1, 'limbo', i * DT), mem(2)] }), 10).maxGroup).toBeGreaterThan(9.9);
  });

  it('NEGATIVE (lone): a last member that never starts again after its cooldown exceeds its own bound', () => {
    const m = run((i) => ({ living: [mem(1, 'none', 0, Math.max(0, 2.6 - i * DT))], events: i === 0 ? [{ kind: 'strike', actorId: 1 }] : [] }), 8);
    expect(m.loneExcess).toBeGreaterThan(0);
  });

  it('a player out of their sight, or not standing (hanging / clinging: the stated hiding place), is no gap', () => {
    const unseen = run(() => ({ living: [mem(1, 'none', 0, 0, false), mem(2, 'none', 0, 0, false)] }), 8);
    expect(unseen.maxGroup).toBe(0);
    const hanging = run(() => ({ living: [mem(1), mem(2)] }), 8, false);
    expect(hanging.maxGroup).toBe(0);
  });
});
