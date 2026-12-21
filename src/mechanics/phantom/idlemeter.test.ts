// The forest bench's no-idle meter (the Mechanics Lead's ruling; Sol's rounds 1–4): the gap from the END of one BOUNDED
// attempt (start/tell → its strike → the end of its recovery, or → a confirmed player interruption) to the START of the next
// qualifying one; ≤ 3.0 s while two or more members live, ≤ its own cooldown + 1.5 s for the last.
// THE ADVERSARIAL TABLE below runs every probe Sol has used against the meter: each must report BEYOND its bound.
import { describe, expect, it } from 'vitest';
import { GROUP_BOUND, IdleMeter, LONE_GRACE, PENDING_MAX, type IdleEvent, type IdleMember } from './idlemeter';

const DT = 1 / 60;
const N = (s: number) => Math.round(s / DT);
type Frame = { living: IdleMember[]; events?: IdleEvent[]; grounded?: boolean };
const mem = (id: number, seq = 'none', seqT = 0, cooldown = 0, sees = true): IdleMember => ({ id, seq, seqT, cooldown, sees });
const ev = (kind: IdleEvent['kind'], actorId: number): IdleEvent => ({ kind, actorId });

function run(frames: (i: number) => Frame, s: number, grounded = true): IdleMeter {
  const m = new IdleMeter();
  for (let i = 0; i <= N(s); i++) {
    const f = frames(i);
    m.frame(i * DT, f.living, f.grounded ?? grounded, f.events ?? []);
  }
  m.finish();
  return m;
}

/** One member's REAL attempt starting at tick `s0`: vanish → … → its strike at +1.65 s → a 1.1 s recovery (timer
 *  advancing) → none with `cooldown` counting down. Returns its frame state at tick i (null before s0). */
function attempt(id: number, s0: number, i: number, cooldown = 2.6): { m: IdleMember; e: IdleEvent[] } | null {
  const k = (i - s0) * DT;
  if (i < s0) return null;
  const e: IdleEvent[] = i === s0 ? [ev('start', id)] : i === s0 + N(1.65) ? [ev('strike', id)] : [];
  if (k < 1.65) return { m: mem(id, 'leap', k), e };
  if (k < 2.75) return { m: mem(id, 'recover', k - 1.65), e };
  return { m: mem(id, 'none', 0, Math.max(0, cooldown - (k - 2.75))), e };
}

describe('the forest bench idle meter: bounded attempts, by group size', () => {
  it('two members alternating real attempts (each start → strike → recovery), one starting every 2 s: the group gap ≤ 3.0 s', () => {
    const m = run((i) => {
      const a = attempt(1, N(4) * Math.floor(i / N(4)), i)!;
      const b = i < N(2) ? { m: mem(2), e: [] } : attempt(2, N(2) + N(4) * Math.floor((i - N(2)) / N(4)), i)!;
      return { living: [a.m, b.m], events: [...a.e, ...b.e] };
    }, 15);
    expect(m.maxGroup).toBeLessThanOrEqual(GROUP_BOUND);
  });

  it('the forest bench, seed 5 — F5’s last member #2314, interrupted at each vanish by the player’s hit (a confirmed interruption ends the attempt): starts every 2.6 s → within its bound', () => {
    // (its vanish begins every 2.6 s; the player's hit lands 0.2 s into it; its cooldown runs from the hit: 2.4 s to the next)
    const m = run((i) => {
      const at = i % N(2.6);
      const events: IdleEvent[] = at === 0 ? [ev('start', 1)] : at === N(0.2) ? [ev('interrupt', 1)] : [];
      if (at < N(0.2)) return { living: [mem(1, 'vanish', at * DT, 0)], events };
      const since = at >= N(0.2) ? (at - N(0.2)) * DT : (at + N(2.4)) * DT;
      return { living: [mem(1, 'none', 0, Math.max(0, 2.4 - since))], events };
    }, 15);
    expect(m.loneExcess).toBeLessThanOrEqual(0);
  });

  it('the forest bench, seed 6 — F4’s last member #2310: strike, 1.1 s recovery, 2.59 s cooldown, hit by the player as it could start (~1.1 s) → a 3.69 s gap, within its own cooldown + 1.5 s', () => {
    const cycle = N(1.65 + 1.1 + 2.59 + 1.1);
    const m = run((i) => {
      const s0 = cycle * Math.floor(i / cycle);
      const a = attempt(1, s0, i, 2.59)!;
      const k = (i - s0) * DT;
      const hits = k > 2.75 + 2.59 && (i - s0) % N(0.4) === 0 ? [ev('interrupt', 1)] : []; // (his hits while it is in no attempt)
      return { living: [a.m], events: [...a.e, ...hits] };
    }, 20);
    expect(m.maxLone).toBeGreaterThan(3.0); // (a lone phantom's rhythm exceeds the group bound — allowed)
    expect(m.maxLone).toBeLessThan(3.75);
    expect(m.loneExcess).toBeLessThanOrEqual(0);
  });

  it('the forest bench, seed 14 — F5’s last member #2314: a hit it SHRUGS OFF mid-leap (its strike lands 0.05 s later), its recovery waiting 0.1 s to land then cut by the next hit, cooldown 2.76 s, next start 2.82 s after → within its bound (the strike and recovery credited)', () => {
    const m = run((i) => {
      const t = i * DT;
      const e: IdleEvent[] = [];
      if (i === 0) e.push(ev('start', 1));
      if (i === N(1.6)) e.push(ev('interrupt', 1));
      if (i === N(1.65)) e.push(ev('strike', 1), ev('hit', 1));
      if (i === N(2.25)) e.push(ev('interrupt', 1));
      if (i === N(5.07)) e.push(ev('start', 1));
      if (i === N(5.07 + 1.65)) e.push(ev('strike', 1));
      if (t < 1.65) return { living: [mem(1, 'leap', t)], events: e };
      if (t < 1.75) return { living: [mem(1, 'recover', 0)], events: e }; // (it falls back to the ground: its recovery waits 0.1 s)
      if (t < 2.25) return { living: [mem(1, 'recover', t - 1.75)], events: e };
      if (t < 5.07) return { living: [mem(1, 'none', 0, Math.max(0, 2.76 - (t - 2.25)))], events: e };
      return { living: [mem(1, t < 5.07 + 1.65 ? 'leap' : 'recover', t - 5.07)], events: e };
    }, 7.5);
    expect(m.loneExcess).toBeLessThanOrEqual(0);
    expect(m.maxLoneAt).toContain('cooldown 2.7');
  });

  it('the forest bench, seed 20 — the old group’s last member killed by the player’s hit in its vanish (a confirmed interruption), a NEW group of three waking on that frame, its first start 0.58 s later → a small group gap', () => {
    const m = run((i) => {
      const t = i * DT;
      if (t < 0.2) return { living: [mem(9, t < 0.05 ? 'none' : 'vanish', t)], events: i === N(0.05) ? [ev('start', 9)] : [] };
      const e: IdleEvent[] = i === N(0.2) ? [ev('interrupt', 9)] : i === N(0.78) ? [ev('start', 1)] : i === N(0.78 + 1.65) ? [ev('strike', 1)] : [];
      return { living: [mem(1, t >= 0.78 ? (t < 2.43 ? 'leap' : 'recover') : 'none', t - 0.78), mem(2), mem(3)], events: e };
    }, 3.5);
    expect(m.maxGroup).toBeLessThan(1.0);
  });

  it('a player out of their sight, or not standing (hanging / clinging: the stated hiding place), is no gap', () => {
    expect(run(() => ({ living: [mem(1, 'none', 0, 0, false), mem(2, 'none', 0, 0, false)] }), 8).maxGroup).toBe(0);
    expect(run(() => ({ living: [mem(1), mem(2)] }), 8, false).maxGroup).toBe(0);
  });

  it('the forest bench, seed 16 — F1’s last member #2200: vanish 22.23 → appears with its mark and TELL 23.08 → the GAME cancels the leap (blocked: he moved) 23.33 → next attempt 25.53, strike 27.2: a full warned attempt the game cancelled ends at the cancel (the Lead’s ruling) — within its own bound', () => {
    // t 0 = 22.23; the lone member's cooldown (2.6 s) restarts at its vanish
    const m = run((i) => {
      const k = i * DT;
      const e: IdleEvent[] = [];
      if (i === 0) e.push(ev('start', 1));
      if (i === N(0.85)) e.push(ev('tell', 1));
      if (i === N(1.1)) e.push(ev('cancelled', 1));
      if (i === N(3.3)) e.push(ev('start', 1));
      if (i === N(3.3 + 1.65)) e.push(ev('strike', 1));
      const seqOf = k < 0.5 ? 'vanish' : k < 0.85 ? 'gone' : k < 1.1 ? 'tell' : k < 3.3 ? 'none' : k < 3.8 ? 'vanish' : k < 4.95 ? 'leap' : k < 6.05 ? 'recover' : 'none';
      const t0 = seqOf === 'vanish' ? (k < 3.3 ? k : k - 3.3) : seqOf === 'gone' ? k - 0.5 : seqOf === 'tell' ? k - 0.85 : seqOf === 'leap' ? k - 3.8 : seqOf === 'recover' ? k - 4.95 : 0;
      return { living: [mem(1, seqOf, t0, seqOf === 'none' ? Math.max(0, 2.6 - k) : 0)], events: e };
    }, 7);
    expect(m.loneExcess).toBeLessThanOrEqual(0);
    expect(m.maxLone).toBeLessThan(2.3);
  });

  it('the no-free-kills hold (the game\u2019s own flag): every living member phased out and holding is no gap — the stand-off on a perch', () => {
    const held = (id: number): IdleMember => ({ ...mem(id, 'gone', 0), held: true });
    expect(run(() => ({ living: [held(1), held(2)] }), 8).maxGroup).toBe(0);
  });

  it('the no-free-kills clock (the game\u2019s own flag): a lone member with NO strike, its clock running 2.0 s, then phased out and held — no gap beyond its bound', () => {
    const m = run((i) => {
      const k = i * DT;
      if (k < 2.0) return { living: [{ ...mem(1, 'none', 0, 0), noStrike: true }] };
      return { living: [{ ...mem(1, 'gone', k - 2.0), held: true }] };
    }, 6);
    expect(m.maxLone).toBeLessThanOrEqual(0.05);
  });

  it('(#429, seed 8) a lone member\u2019s warned leap that ends with NO SWING (he moved) then recovers 1.1 s and cools down 2.57 s: its next start is inside its bound', () => {
    // seed 8, #2313: tell 104.28, leap 104.78, cancelled 105.08 → recover → none at 106.20 (cooldown 2.57) → vanish 108.78
    const m = run((i) => {
      const k = i * DT;
      const ev: IdleEvent[] = [];
      if (Math.abs(k - 0.28) < DT / 2) ev.push({ kind: 'tell', actorId: 1 });
      if (Math.abs(k - 1.08) < DT / 2) ev.push({ kind: 'cancelled', actorId: 1 });
      if (Math.abs(k - 4.78) < DT / 2) ev.push({ kind: 'start', actorId: 1 });
      if (Math.abs(k - 5.63) < DT / 2) ev.push({ kind: 'tell', actorId: 1 });
      if (Math.abs(k - 6.13) < DT / 2) ev.push({ kind: 'strike', actorId: 1 });
      const seq = k < 0.28 ? 'gone' : k < 0.78 ? 'tell' : k < 1.08 ? 'leap' : k < 2.2 ? 'recover' : k < 4.78 ? 'none' : k < 5.13 ? 'vanish' : k < 5.63 ? 'gone' : k < 6.13 ? 'tell' : 'recover';
      const st = seq === 'recover' ? (k < 2.2 ? k - 1.08 : k - 6.13) : 0;
      const cd = seq === 'none' ? Math.max(0, 2.57 - (k - 2.2)) : 0;
      return { living: [mem(1, seq as never, st, cd)], events: ev };
    }, 7);
    expect(m.loneExcess).toBeLessThanOrEqual(0);
  });

  // THE ADVERSARIAL TABLE: every probe Sol has used (rounds 1–4). Each must be reported BEYOND its bound.
  const PROBES: { name: string; s: number; frames: (i: number) => Frame; beyond: (m: IdleMeter) => boolean; expect: string }[] = [
    {
      name: 'seed 16 ruling: an attempt CANCELLED BY THE GAME BEFORE ANY TELL, every 2 s for 10 s, two members (earns nothing: abort churn)',
      s: 10, frames: (i) => ({ living: [mem(1, i % N(2) < N(0.4) ? 'vanish' : 'none', 0), mem(2)], events: i % N(2) === 0 ? [ev('start', 1)] : i % N(2) === N(0.3) ? [ev('cancelled', 1)] : [] }),
      beyond: (m) => m.maxGroup > 9.9, expect: 'gap > 9.9 s',
    },
    {
      name: 'tops: a member FLAGGED with no strike for 6 s and never phased out (the flag earns at most the 2.0 s clock)',
      s: 6, frames: () => ({ living: [{ ...mem(1), noStrike: true }, mem(2)] }),
      beyond: (m) => m.maxGroup > 3.9, expect: 'gap > 3.9 s',
    },
    {
      name: 'tops: one member held by the no-free-kills rule, the other standing in sight doing nothing for 6 s',
      s: 6, frames: () => ({ living: [{ ...mem(1, 'gone', 0), held: true }, mem(2)] }),
      beyond: (m) => m.maxGroup > 5.9, expect: 'gap > 5.9 s',
    },
    {
      name: 'tops: vanish / gone churn WITHOUT the hold flag for 10 s (being gone earns nothing by itself)',
      s: 10, frames: (i) => ({ living: [mem(1, i % 30 < 15 ? 'vanish' : 'gone', 0), mem(2)] }),
      beyond: (m) => m.maxGroup > 9.9, expect: 'gap > 9.9 s',
    },
    {
      name: 'r2: a recovery FROZEN 6 s (timer held at 0), two members, no events',
      s: 6, frames: () => ({ living: [mem(1, 'recover', 0), mem(2)] }),
      beyond: (m) => m.maxGroup > 5.9, expect: 'gap > 5.9 s',
    },
    {
      name: 'r2: a REAL strike whose recovery then freezes (timer stops at 0.5 s) for 7 s',
      s: 8, frames: (i) => {
        const e = i === 1 ? [ev('start', 1)] : i === N(0.5) ? [ev('strike', 1)] : [];
        const t = i * DT;
        return { living: [t < 0.5 ? mem(1, 'leap', t) : mem(1, 'recover', Math.min(0.5, t - 0.5)), mem(2)], events: e };
      },
      beyond: (m) => m.maxGroup > 6.5, expect: 'gap > 6.5 s',
    },
    {
      name: 'r2: events of a NON-member (tells, strikes, interrupts) every 2 s for 15 s',
      s: 15, frames: (i) => ({ living: [mem(1), mem(2)], events: i % N(2) === 0 ? [ev('tell', 999), ev('strike', 999), ev('interrupt', 999)] : [] }),
      beyond: (m) => m.maxGroup > 14, expect: 'gap > 14 s',
    },
    {
      name: 'r2: the player HITS a member that is in no attempt, every 2 s for 15 s',
      s: 15, frames: (i) => ({ living: [mem(1), mem(2)], events: i > 0 && i % N(2) === 0 ? [ev('interrupt', 1)] : [] }),
      beyond: (m) => m.maxGroup > 14, expect: 'gap > 14 s',
    },
    {
      name: 'r3: PHASE CHURN vanish ↔ gone at timer 0 for 10 s',
      s: 10, frames: (i) => ({ living: [mem(1, i % 2 ? 'vanish' : 'gone', 0), mem(2)] }),
      beyond: (m) => m.maxGroup > 9.9, expect: 'gap > 9.9 s',
    },
    {
      name: 'r3: LIMBO retrying its rest spot for 10 s (timer advancing, never leaving)',
      s: 10, frames: (i) => ({ living: [mem(1, 'limbo', i * DT), mem(2)] }),
      beyond: (m) => m.maxGroup > 9.9, expect: 'gap > 9.9 s',
    },
    {
      name: 'r4: ABORT-STARTS — two members alternating starts every 2 s that abort at once (no strike, no interruption) for 10 s',
      s: 10, frames: (i) => {
        const at = i % N(2);
        const who = Math.floor(i / N(2)) % 2 ? 2 : 1;
        const e = i > 0 && at === 0 ? [ev('start', who)] : [];
        return { living: [mem(1, who === 1 && i > 0 && at < 6 ? 'vanish' : 'none', at * DT), mem(2, who === 2 && at < 6 ? 'vanish' : 'none', at * DT)], events: e };
      },
      beyond: (m) => m.maxGroup > 9, expect: 'gap > 9 s',
    },
    {
      name: `r4: a PHASE TIMER WITHOUT EXIT — a start, then 'gone' advancing 10 s, never reaching a strike (expires after ${PENDING_MAX.toFixed(2)} s)`,
      s: 10, frames: (i) => ({ living: [mem(1, i === 0 ? 'none' : 'gone', i * DT), mem(2)], events: i === 1 ? [ev('start', 1)] : [] }),
      beyond: (m) => m.maxGroup > 9.9, expect: 'gap > 9.9 s',
    },
    {
      name: 'r4: RELABELLED COOLDOWN — survivor’s cooldown 0.50 s at the gap’s start, its teammate dies at 2.75 s, it never starts: judged by the cooldown it actually has at the death (0) → over 1.5 s at 4.5 s',
      s: 4.5, frames: (i) => {
        const t = i * DT;
        return { living: t < 2.75 ? [mem(1, 'none', 0, Math.max(0, 0.5 - t)), mem(2)] : [mem(1, 'none', 0, 0)] };
      },
      beyond: (m) => m.loneExcess > 0.2 && m.maxLoneAt.includes('cooldown 0.00') && m.maxGroup > 2.7 && m.maxGroup <= GROUP_BOUND,
      expect: 'group gap 2.75 s scored as a group; then lone gap 1.75 s > its 1.5 s bound (no 2.75 s cooldown invented)',
    },
    {
      name: 'r4: OFF-BY-ONE — a 181-tick gap (3.0167 s) closed by a qualifying start on its 181st tick',
      s: 5, frames: (i) => ({ living: [mem(1, i >= N(181 / 60) ? 'leap' : 'none', 0), mem(2)], events: i === 181 ? [ev('start', 1)] : i === 200 ? [ev('strike', 1)] : [] }),
      beyond: (m) => m.maxGroup > GROUP_BOUND + 0.01, expect: 'gap ≥ 3.0167 s',
    },
    {
      name: 'r4 (trace): a hit the member SHRUGS OFF on an attempt that then never strikes (its sequence runs on, expires)',
      s: 10, frames: (i) => ({ living: [mem(1, i < 6 ? 'none' : 'gone', i * DT), mem(2)], events: i === 6 ? [ev('start', 1)] : i === 18 ? [ev('interrupt', 1)] : [] }),
      beyond: (m) => m.maxGroup > 9, expect: 'gap > 9 s',
    },
    {
      name: 'r4 (trace): a NEW group waking does not hide the old group’s idle (two members idle 4 s, then a group of three joins)',
      s: 6, frames: (i) => ({ living: i * DT < 4 ? [mem(1), mem(2)] : [mem(1), mem(2), mem(3), mem(4), mem(5)] }),
      beyond: (m) => m.maxGroup > 3.9, expect: 'gap > 3.9 s',
    },
    {
      name: 'r5: a portal starts at 2.65 s, the player kills a DIFFERENT member at 3.60 s (3 → 2), the portal is BLOCKED at 3.75 s (no strike, no interruption): the old interval is scored through the death',
      s: 5, frames: (i) => {
        const t = i * DT;
        const p1 = t >= 2.65 && t < 3.75 ? mem(1, t < 3.0 ? 'vanish' : 'gone', t - 2.65) : mem(1);
        return { living: t < 3.6 ? [p1, mem(2), mem(3)] : [p1, mem(2)], events: i === N(2.65) ? [ev('start', 1)] : [] };
      },
      beyond: (m) => m.maxGroup >= 3.59, expect: 'gap ≥ 3.59 s (was reported 2.65 s)',
    },
    {
      name: 'r5: the same blocked portal, and the player JUMPS at 3.60 s (off the ground 0.5 s) while it is pending: the grounded interval is not erased',
      s: 5, frames: (i) => {
        const t = i * DT;
        const p1 = t >= 2.65 && t < 3.75 ? mem(1, t < 3.0 ? 'vanish' : 'gone', t - 2.65) : mem(1);
        return { living: [p1, mem(2)], events: i === N(2.65) ? [ev('start', 1)] : [], grounded: !(t >= 3.6 && t < 4.1) };
      },
      beyond: (m) => m.maxGroup >= 3.57, expect: 'gap ≥ 3.57 s (was reported 2.63 s)',
    },
    {
      name: 'lone: a last member that never starts again after its 2.6 s cooldown',
      s: 8, frames: (i) => ({ living: [mem(1, 'none', 0, Math.max(0, 2.6 - i * DT))] }),
      beyond: (m) => m.loneExcess > 0, expect: 'beyond cooldown + 1.5 s',
    },
  ];
  for (const p of PROBES) {
    it(`ADVERSARIAL — ${p.name}: ${p.expect}`, () => {
      const m = run(p.frames, p.s);
      const said = `group ${m.maxGroup.toFixed(4)} s · lone ${m.maxLone.toFixed(4)} s (excess ${Number.isFinite(m.loneExcess) ? m.loneExcess.toFixed(4) : '-'}) ${m.maxLoneAt}`;
      expect(p.beyond(m), said).toBe(true);
    });
  }

  it('the lone bound is the survivor’s cooldown + 1.5 s', () => {
    expect(LONE_GRACE).toBe(1.5);
    expect(GROUP_BOUND).toBe(3.0);
  });
});
