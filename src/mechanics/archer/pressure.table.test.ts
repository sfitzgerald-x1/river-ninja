// ARCHER PRESSURE — THE TABLE TEST of the one predicate (pressure.ts): turns in use and the queue, derived from the world.
// (A) LIFECYCLE: a shooter in each state {drawing, releasing, arrow flying, cooling} × each event {killed, killed then
//     retired, killed then replaced by a same-id successor, living retired, living replaced, raw removal, the group
//     replaced + an immediate resume} × {one target, two targets}: at every later step, the turns in use = the physical
//     threats (live archers drawing / releasing + the shooters of DANGEROUS arrows) + the live coolers — so the count
//     FALLS the step the arrow is gone (no leak), physical threats never exceed k, and a turn at one target is never
//     counted at another.
// (B) THE QUEUE: an archer's eligibility timeline {never blocked, blocked then clear, queued then blocked, blocked 0.3 s
//     then clear} × {a turn frees before / after it is eligible again}: a CONTINUOUSLY eligible archer takes the turn on
//     the step it is free; one returning from a lapse has a FRESH age (it queues behind those who stayed).
import { describe, expect, it } from 'vitest';
import type { Actor } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import type { PhysicsWorld } from '../../core/physics';
import { maySlot, noteArrow, PRESSURE, stampEligible, turnsInUse, type Eligibility, type PressureArcher, type PressureFacts } from './pressure';

const T = 1; // the target
const T2 = 2; // a second target
const DT = FIXED_DT;

/** A stand-in archer: exactly the facts the predicate reads, set by the table. */
class Fake implements Partial<Actor> {
  alive_ = true;
  shootingAt: number | null = null;
  coolingAt: number | null = null;
  fortBidAt = -Infinity;
  fortBid: number | null = null;
  fortGapAt = -Infinity;
  readonly elig: Eligibility = { eligibleAt: -Infinity, eligibleSince: -Infinity, waitFor: null, admitAt: -Infinity };
  constructor(readonly id: number) {}
  alive() {
    return this.alive_;
  }
  pressureFacts(): PressureFacts {
    const live = this.alive_;
    return { shootingAt: live ? this.shootingAt : null, coolingAt: live ? this.coolingAt : null, eligibleAt: live ? this.elig.eligibleAt : -Infinity, eligibleSince: this.elig.eligibleSince, waitsFor: this.elig.waitFor, admitAt: live ? this.elig.eligibleAt : -Infinity, fortBidAt: this.fortBidAt, fortBid: this.fortBid, fortGapAt: this.fortGapAt };
  }
}
class Arrow {
  live = true;
  stuck = false;
  alive() {
    return this.live;
  }
  isStuck() {
    return this.stuck;
  }
}
const asP = (f: Fake) => f as unknown as PressureArcher;
const acts = (fs: Fake[]) => fs as unknown as Actor[];

type State = 'drawing' | 'releasing' | 'arrow flying' | 'cooling';
type Event = 'killed' | 'killed then retired' | 'killed then replaced (same id)' | 'living retired' | 'living replaced' | 'raw removal' | 'group replaced + resume';

/** Physical threats at `tgt` from the world as the table sets it: live archers drawing / releasing, shooters of dangerous arrows. */
function physical(actors: Fake[], arrows: { a: Arrow; shooter: object; target: number }[], tgt: number): Set<object> {
  const s = new Set<object>();
  for (const f of actors) if (f.alive_ && f.shootingAt === tgt) s.add(f);
  for (const r of arrows) if (r.target === tgt && r.a.live && !r.a.stuck) s.add(r.shooter);
  return s;
}

describe('THE PREDICATE (A): turns in use derived from the world — every shooter state × every lifecycle event × one / two targets', () => {
  const STATES: State[] = ['drawing', 'releasing', 'arrow flying', 'cooling'];
  const EVENTS: Event[] = ['killed', 'killed then retired', 'killed then replaced (same id)', 'living retired', 'living replaced', 'raw removal', 'group replaced + resume'];
  for (const targets of [1, 2] as const)
    for (const state of STATES)
      it(`a shooter ${state} at the target (${targets === 1 ? 'one target' : 'two targets'}), each event: turns = physical threats + live coolers at every later step; physical ≤ k; no leak`, () => {
        const rows: string[] = [];
        for (const ev of EVENTS) {
          const world = {} as PhysicsWorld;
          const S = new Fake(7);
          const other = new Fake(8); // another archer drawing at the target all along (a second turn)
          other.shootingAt = T;
          let actors: Fake[] = [S, other];
          const arrows: { a: Arrow; shooter: object; target: number }[] = [];
          // the shooter's state at the target
          const arrow = new Arrow();
          if (state === 'drawing') S.shootingAt = T;
          if (state === 'releasing') {
            S.shootingAt = T;
            noteArrow(world, arrow, S, T);
            arrows.push({ a: arrow, shooter: S, target: T });
          }
          if (state === 'arrow flying') {
            S.coolingAt = T;
            noteArrow(world, arrow, S, T);
            arrows.push({ a: arrow, shooter: S, target: T });
          }
          if (state === 'cooling') S.coolingAt = T;
          // (two targets: the same shooter state at T2 on a second shooter, which no event touches)
          const S2 = new Fake(9);
          if (targets === 2) {
            S2.shootingAt = T2;
            actors.push(S2);
          }
          // the event
          const successor = new Fake(7);
          if (ev === 'killed') S.alive_ = false;
          if (ev === 'killed then retired') {
            S.alive_ = false;
            actors = actors.filter((a) => a !== S); // (a dead archer's retirement keeps its arrow flying)
          }
          if (ev === 'killed then replaced (same id)') {
            S.alive_ = false;
            actors = actors.map((a) => (a === S ? successor : a));
          }
          if (ev === 'living retired') {
            arrow.live = false; // (a living archer's retirement cuts its arrow)
            actors = actors.filter((a) => a !== S);
          }
          if (ev === 'living replaced') actors = actors.map((a) => (a === S ? successor : a));
          if (ev === 'raw removal') actors = actors.filter((a) => a !== S);
          if (ev === 'group replaced + resume') actors = actors.map((a) => (a === S ? successor : a));
          // the steps after: the arrow lands at step 30, the cooldown would end at step 90
          let maxPhysical = 0;
          let fell = true;
          let leak = '';
          for (let step = 0; step < 120; step++) {
            if (step === 30) arrow.live = false;
            if (step === 90 && S.alive_) S.coolingAt = null;
            const ph = physical(actors, arrows, T);
            const coolers = actors.filter((f) => f.alive_ && f.coolingAt === T && !ph.has(f)).length;
            const used = turnsInUse(world, acts(actors), T).length;
            maxPhysical = Math.max(maxPhysical, ph.size);
            if (used !== ph.size + coolers && !leak) leak = `step ${step}: turns ${used}, physical ${ph.size} + coolers ${coolers}`;
            if (step === 31 && (state === 'releasing' || state === 'arrow flying') && ev !== 'living retired' && used > ph.size + coolers) fell = false;
            // two targets: T2's turn is never counted at T, nor T's at T2
            if (targets === 2) expect(turnsInUse(world, acts(actors), T2), `${ev}: T2`).toEqual([9]);
          }
          rows.push(`${ev}: max physical ${maxPhysical}${leak ? ` LEAK ${leak}` : ''}`);
          expect(leak, `${state} × ${ev}`).toBe('');
          expect(fell, `${state} × ${ev}: the count falls the step the arrow is gone`).toBe(true);
          expect(maxPhysical, `${state} × ${ev}`).toBeLessThanOrEqual(PRESSURE.k);
        }
        console.log(`[pressure-table] ${state}, ${targets} target(s): ${rows.join(' · ')}`);
      });
  it("a stuck remnant claims nothing; a dead shooter's arrow claims its turn exactly while it flies", () => {
    const world = {} as PhysicsWorld;
    const S = new Fake(7);
    S.alive_ = false;
    const a = new Arrow();
    noteArrow(world, a, S, T);
    expect(turnsInUse(world, [], T)).toEqual([7]);
    a.stuck = true;
    expect(turnsInUse(world, [], T)).toEqual([]);
  });
});

describe('THE PREDICATE (B): the queue — eligibility timelines × a turn freeing before / after', () => {
  // ('refused by a hunt': he stands inside a hunt's ground — a no-draw zone — from step 50 to 80: the archer is not
  // eligible there, so it holds no place; it returns with a fresh age)
  type Timeline = 'never blocked' | 'blocked then clear' | 'queued then blocked' | 'blocked 0.3 s then clear' | 'refused by a hunt 0.5 s then clear';
  /** Is archer W eligible on step `s` of its timeline (60 steps a second; the event at step 60)? */
  const eligibleOn = (tl: Timeline, s: number) =>
    tl === 'never blocked' ? true : tl === 'blocked then clear' ? s >= 60 : tl === 'queued then blocked' ? s < 60 : tl === 'refused by a hunt 0.5 s then clear' ? !(s >= 50 && s < 80) : !(s >= 60 && s < 78);
  for (const tl of ['never blocked', 'blocked then clear', 'queued then blocked', 'blocked 0.3 s then clear', 'refused by a hunt 0.5 s then clear'] as Timeline[])
    for (const frees of ['before', 'after'] as const)
      it(`W ${tl}; a rival R eligible all along from step 30; the second turn frees ${frees} step 60: who takes it, on which step`, () => {
        const world = {} as PhysicsWorld;
        const holder = new Fake(1);
        holder.shootingAt = T; // one turn held all along: one free turn when the other frees
        const busy = new Fake(2);
        busy.shootingAt = T; // the other turn, freed at step `freeAt`
        const W = new Fake(10);
        const R = new Fake(11);
        const actors = [holder, busy, W, R];
        const freeAt = frees === 'before' ? 45 : 120;
        let took: { who: string; step: number } | null = null;
        for (let s = 0; s < 200 && !took; s++) {
          const now = s * DT;
          if (s === freeAt) busy.shootingAt = null;
          // each eligible archer stamps, then asks (W first, as the update order has it)
          for (const [f, el] of [
            [W, eligibleOn(tl, s)],
            [R, s >= 30],
          ] as const) {
            if (!el) continue;
            stampEligible(f.elig, now, DT, T);
            if (!took && maySlot(world, acts(actors), asP(f), T, now, DT)) took = { who: f === W ? 'W' : 'R', step: s };
          }
        }
        console.log(`[pressure-table] W ${tl}, turn frees ${frees}: ${took ? `${took.who} at step ${took.step}` : 'nobody'}`);
        expect(took).not.toBeNull();
        // the expectation, from the rule: W is older than R iff W has been eligible continuously since before step 30
        let wContinuous = true;
        for (let s = 0; s <= freeAt; s++) if (!eligibleOn(tl, s)) wContinuous = false;
        if (wContinuous) expect(took).toEqual({ who: 'W', step: freeAt });
        else expect(took).toEqual({ who: 'R', step: freeAt });
      });
});

/** A stand-in whose facts read its own admission and fort bid (the re-read's cases). */
class Bidder extends Fake {
  pressureFacts(): PressureFacts {
    const f = super.pressureFacts();
    return { ...f, admitAt: this.alive_ ? this.elig.admitAt : -Infinity };
  }
}

describe("SOL #446 re-read: one award decision; an admission belongs to its eligibility period", () => {
  it('(1) a fort nominee and an OLDER field waiter who can draw, one turn free: the field waiter wins it, whatever the update order', () => {
    const world = {} as PhysicsWorld;
    const H = new Bidder(1);
    H.shootingAt = T; // one turn held: one free
    const F = new Bidder(10); // the field waiter, eligible since step 0
    const P = new Bidder(20); // the fort's nominee, eligible since step 30
    const actors = [H, F, P];
    for (let s = 0; s <= 60; s++) {
      const now = s * DT;
      stampEligible(F.elig, now, DT, T);
      F.elig.admitAt = now;
      if (s >= 30) {
        stampEligible(P.elig, now, DT, T);
        P.elig.admitAt = now;
        P.fortBidAt = now;
        P.fortBid = 7;
      }
    }
    const now = 60 * DT;
    const fortSays = maySlot(world, acts(actors), asP(P), T, now, DT, true);
    const fieldSays = maySlot(world, acts(actors), asP(F), T, now, DT);
    console.log(`[pressure-table] re-read (1): the fort's nominee ${fortSays ? 'AWARDED' : 'waits'}, the older field waiter ${fieldSays ? 'awarded' : 'WAITS'}`);
    expect(fortSays, "the fort's nominee waits behind the older field waiter").toBe(false);
    expect(fieldSays, 'the older field waiter takes the turn').toBe(true);
  });
  it('(2) a waiter whose eligibility lapsed and restarted carries no admission from before the lapse: it blocks nobody until its books admit a draw again', () => {
    const world = {} as PhysicsWorld;
    const H = new Bidder(1);
    H.shootingAt = T;
    const W = new Bidder(10); // admitted until step 30, its lane blocked 31–35, eligible again from 36, its books refusing it since
    const C = new Bidder(11); // the clear archer, eligible and admitted from step 40
    const actors = [H, W, C];
    let took = -1;
    for (let s = 0; s <= 120 && took < 0; s++) {
      const now = s * DT;
      if (s <= 30 || s >= 36) {
        stampEligible(W.elig, now, DT, T);
        if (s <= 30) W.elig.admitAt = now;
      }
      if (s >= 40) {
        stampEligible(C.elig, now, DT, T);
        C.elig.admitAt = now;
        if (maySlot(world, acts(actors), asP(C), T, now, DT)) took = s;
      }
    }
    console.log(`[pressure-table] re-read (2): the clear archer takes the free turn at step ${took}`);
    expect(took, 'the clear archer takes the free turn as soon as it is eligible').toBe(40);
  });
});
