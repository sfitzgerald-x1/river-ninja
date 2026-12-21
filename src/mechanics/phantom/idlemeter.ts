// THE NO-IDLE METER (the forest bench's; the Mechanics Lead's ruling, Sol's rounds 1–4): the gap from the END of one
// BOUNDED attack attempt of an awake PURSUING group to the START of its next qualifying one, while a STANDING player is in
// its sight.
//   An ATTEMPT opens on a member's 'start' (its portal's vanish beginning) or 'tell'. It QUALIFIES only when it reaches its
//   strike (a 'strike' or a 'hit' it lands on the player) or when a confirmed player interruption ends it (an 'interrupt' —
//   the player's damaging hit on that member — AFTER WHICH the attempt actually ends: its sequence stops, or it dies; a hit it
//   shrugs off and strikes through leaves the attempt to qualify by its strike). An attempt that ends without either (an abort), or that runs longer than a
//   normal attempt can (`pendingMax`: vanish + unseen + the longest slot wait + tell + leap) without qualifying, earns
//   NOTHING: its time stays idle. A struck attempt stays busy through its recovery only on frames where its phase timer
//   advances; a timer HELD (a recovery that waits to land first) is uncredited for up to STALL_MAX, and held longer it is
//   frozen and the attempt ends at its last advancing frame; an interrupted one ends at the interruption. Phase changes, timers advancing
//   outside a qualified attempt ('gone', 'limbo', churn) and other actors' events earn nothing.
//   An attempt that reached its TELL and is then CANCELLED by the game ('cancelled': a blocked landing, a lost target) ends at
//   the cancel, as an interruption does (the Lead's ruling on seed 16); one cancelled before any tell earns nothing. A warned
//   leap cancelled at its end with NO SWING (he moved: its cut could not land) that goes on into its recovery runs through
//   that recovery as a struck attempt does (#429).
//   A gap is scored INCLUDING the frame that closes it (the qualifying attempt's start − the previous end).
//   The bound is BY GROUP SIZE: while two or more members live, a gap ≤ 3.0 s; for the LAST living member, ≤ its own
//   cooldown + 1.5 s. A change of MEMBERSHIP (a death, or a new group waking) starts a new interval (the gap so far is scored
//   under the size it had, then elapsed resets, and a survivor's bound takes the cooldown it ACTUALLY has at that moment: no
//   earlier group time is relabelled). A BOUNDARY (a membership change, or the player leaving their sight or the ground) that
//   falls while an attempt is still undecided keeps the OLD interval and its bound OPEN until that attempt resolves: if it
//   qualifies, the old gap ends at its start; if it aborts, is blocked or expires, the old gap is scored THROUGH the boundary
//   under the old bound (Sol, round 5).
// Pure: the bench feeds it one frame per sim step; its tests feed it synthetic frames.
import { PHANTOM } from '../shared/tuning';
import { PHANTOM_AI } from './phantom';

/** Is a phantom's 'teleport' vanish an ATTACK start? Only when it is in its own vanish sequence at the event: the attack
 *  path sets seq = 'vanish' before it emits; a RETREAT (a group letting go, a reset: every member vanishing home) emits
 *  with no sequence ('none') — never an attempt, never a start (Sol, PR #427). */
export function attackVanish(seq: string): boolean {
  return seq === 'vanish';
}

/** One LIVING member of the measured pursuing group, as the meter sees it on a frame. */
export interface IdleMember {
  id: number;
  /** it can see the player this frame */
  sees: boolean;
  /** its sequence phase ('none' when it is in no sequence) */
  seq: string;
  /** its phase timer (s) */
  seqT: number;
  /** the cooldown left before its next attempt may start (s) */
  cooldown: number;
  /** phased out by the no-free-kills rule (the game's own hold flag: gone, holding until a strike of any kind exists) —
   *  it does not face him, so it does not count as seeing him. Never inferred from its phases (vanish / gone churn earns
   *  nothing). */
  held?: boolean;
  /** its no-free-kills clock is running (the game's own flag: it has NO strike of any kind against him) — that time is
   *  governed by the no-free-kills rule (a phase-out within PHANTOM_AI.perchPhaseOut), not by the never-idle bound: it
   *  counts as accounted for, for at most perchPhaseOut + one tick per run (longer is idle). */
  noStrike?: boolean;
}

/** A frame's event: what a phantom (`actorId`) did, (`interrupt`) what the player's damaging hit did to it, or
 *  (`cancelled`) the GAME cancelled its attempt (a blocked landing, a lost target — any reason but his hit or a death). */
export interface IdleEvent {
  kind: 'start' | 'arrive' | 'tell' | 'strike' | 'hit' | 'interrupt' | 'cancelled';
  actorId: number;
}

/** The lone survivor's allowance beyond its own cooldown (s): the player's interruptions at the moment it could start. */
export const LONE_GRACE = 1.5;
/** A group of two or more: the longest gap between attempts (s). */
export const GROUP_BOUND = 3.0;
/** The longest a normal attempt runs from its start to its strike (s): vanish + unseen + the longest slot wait + tell + leap. */
export const PENDING_MAX = PHANTOM.vanishTime + PHANTOM.unseenTime + PHANTOM_AI.maxHold + PHANTOM.appearTell + PHANTOM.leapTime;

/** A struck attempt whose phase timer is held (a recovery falling to the ground first) survives this long uncredited (s);
 *  held longer, it is FROZEN and ends at its last advancing frame. */
export const STALL_MAX = 0.5;
const DT_EPS = 1e-6;

type Attempt = { startT: number; state: 'pending' | 'struck'; hit: boolean; stall: number; told: boolean };
/** An interval closed by a boundary while attempts were undecided: judged when they resolve. */
type Held = { lastEnd: number; until: number; size: number; loneCd: number | null; open: Set<number>; note: string };

export class IdleMeter {
  private prev = new Map<number, { seq: string; seqT: number }>();
  private prevIds = new Set<number>();
  private att = new Map<number, Attempt>();
  /** per member: how long its current no-strike run has lasted (s) */
  private noStrikeRun = new Map<number, number>();
  private held: Held[] = [];
  private lastEnd = 0;
  private started = false;
  /** the previous frame counted (living, seen, the player standing) */
  private counting = false;
  private size = 0;
  /** the lone survivor's cooldown at the start of the current interval (s), or null until read */
  private loneCd: number | null = null;
  private t = 0;
  private lastT: number | null = null;
  maxGroup = 0;
  maxGroupAt = '';
  maxLone = 0;
  /** the most a last member's gap exceeded its own bound by (s; ≤ 0 = within) */
  loneExcess = -Infinity;
  maxLoneAt = '';

  constructor(private readonly pendingMax = PENDING_MAX) {}

  private score(gap: number, note: string, size = this.size, loneCd = this.loneCd): void {
    if (gap <= 0) return;
    if (size >= 2) {
      if (gap > this.maxGroup) {
        this.maxGroup = gap;
        this.maxGroupAt = note;
      }
      return;
    }
    if (size !== 1 || loneCd === null) return;
    if (gap > this.maxLone) this.maxLone = gap;
    const excess = gap - (loneCd + LONE_GRACE);
    if (excess > this.loneExcess) {
      this.loneExcess = excess;
      this.maxLoneAt = `${note} (its cooldown ${loneCd.toFixed(2)} s, bound ${(loneCd + LONE_GRACE).toFixed(2)} s)`;
    }
  }

  /** a new interval starts at `t` (an attempt's end, a reset, a death) */
  private restart(t: number): void {
    this.lastEnd = t;
    this.loneCd = null;
  }

  /** the undecided attempts (pending, or struck with a held timer) */
  private undecided(): number[] {
    return [...this.att.entries()].filter(([, a]) => a.state === 'pending' || a.stall > 0).map(([id]) => id);
  }

  /** a boundary at `until`: with undecided attempts the current interval is HELD open; otherwise its gap is scored now */
  private boundary(until: number, note: string, living: readonly IdleMember[]): void {
    const open = this.undecided();
    const loneCd = this.loneCd ?? (this.size === 1 && living.length ? living[0].cooldown : null);
    if (open.length) this.held.push({ lastEnd: this.lastEnd, until, size: this.size, loneCd, open: new Set(open), note });
    else this.score(until - this.lastEnd, note, this.size, loneCd);
  }

  /** attempt `id` qualified (started at `startT`): every held interval waiting on it ends at that start */
  private qualified(id: number, startT: number | null): void {
    this.held = this.held.filter((h) => {
      if (!h.open.has(id)) return true;
      if (startT !== null) this.score(startT - h.lastEnd, h.note, h.size, h.loneCd);
      return false;
    });
  }

  /** attempt `id` resolved WITHOUT qualifying: a held interval none of whose attempts can still qualify is scored through */
  private failed(id: number): void {
    this.held = this.held.filter((h) => {
      if (!h.open.delete(id)) return true;
      if (h.open.size) return true;
      this.score(h.until - h.lastEnd, h.note, h.size, h.loneCd);
      return false;
    });
  }

  frame(t: number, living: readonly IdleMember[], playerGrounded: boolean, events: readonly IdleEvent[], note = ''): void {
    this.lastT = this.t;
    this.t = t;
    const ids = new Set(living.map((m) => m.id));
    const was = this.prevIds;
    const seq = new Map(living.map((m) => [m.id, m.seq]));
    // events: open, qualify, end attempts — the measured group's only (members living now or on the previous frame: a
    // killing hit still counts)
    for (const e of events) {
      if (!ids.has(e.actorId) && !was.has(e.actorId)) continue;
      const a = this.att.get(e.actorId);
      if (e.kind === 'start' || e.kind === 'tell') {
        if (!a && ids.has(e.actorId)) this.att.set(e.actorId, { startT: t, state: 'pending', hit: false, stall: 0, told: e.kind === 'tell' });
        else if (a && e.kind === 'tell') a.told = true;
      } else if (e.kind === 'cancelled' && a && a.state === 'pending' && a.told && seq.get(e.actorId) === 'recover') {
        // (#429) a WARNED leap that ends with NO SWING (its cut could not land from its final landing: he moved during the
        // tell) and goes on into its recovery is a completed attempt like a strike: it runs through that recovery
        this.score(a.startT - this.lastEnd, note);
        this.qualified(e.actorId, a.startT);
        a.state = 'struck';
      } else if (e.kind === 'cancelled' && a && a.state === 'pending' && a.told) {
        // (the Lead's ruling, seed 16) a full WARNED attempt — it reached its tell — that the game then cancelled is not
        // idle: it ends at the cancel, like an interruption. A cancel before any tell earns nothing (abort churn).
        this.interrupted(e.actorId, a, t, note);
      } else if ((e.kind === 'strike' || e.kind === 'hit') && a && a.state === 'pending') {
        this.score(a.startT - this.lastEnd, note); // (the gap this attempt closes, its own start frame included)
        this.qualified(e.actorId, a.startT);
        a.state = 'struck';
      } else if (e.kind === 'interrupt' && a && a.state === 'pending') {
        a.hit = true; // (a confirmed interruption only if the attempt then ENDS: its sequence stops, or the member dies)
        if (!ids.has(e.actorId)) this.interrupted(e.actorId, a, t, note);
      }
    }
    // members gone this frame: an attempt the player's hit ended by killing it is interrupted; any other is dropped
    for (const [id, a] of [...this.att.entries()]) {
      if (ids.has(id)) continue;
      if (a.state === 'pending' && a.hit) this.interrupted(id, a, t, note);
      else {
        this.att.delete(id);
        this.failed(id);
      }
    }
    // a change of membership (a death, or a member / a new group joining): a boundary under the size it had; a new interval
    const changed = this.started && this.counting && (living.length !== was.size || living.some((m) => !was.has(m.id)));
    if (changed) {
      this.boundary(t, note, living);
      this.size = living.length;
      this.restart(t);
    }
    this.prevIds = ids;
    // attempts' progress: a struck one is busy while its timer advances; a pending one is interrupted, aborts or expires
    let busy = false;
    for (const m of living) {
      const a = this.att.get(m.id);
      const p = this.prev.get(m.id);
      if (a) {
        if (a.state === 'struck') {
          const advancing = m.seq !== 'none' && m.seq !== 'limbo' && !!p && ((p.seq === m.seq && m.seqT > p.seqT + 1e-9) || (m.seq === 'recover' && p.seq !== 'recover'));
          const held = m.seq !== 'none' && m.seq !== 'limbo' && !advancing;
          if (advancing) {
            busy = true;
            if (a.stall > 0) this.qualified(m.id, null); // (its held timer moved again: it was busy all along)
            a.stall = 0;
          } else if (held && a.stall + DT_EPS < STALL_MAX) {
            a.stall += t - (this.lastT ?? t); // (a held timer — a recovery waiting to land — is not credited; up to STALL_MAX)
          } else {
            this.att.delete(m.id); // (its recovery ended, or froze: the attempt ended on its last advancing frame = lastEnd)
            if (a.stall > 0) this.failed(m.id);
            this.loneCd = null;
          }
        } else if (seq.get(m.id) === 'none' && a.startT < t) {
          if (a.hit) this.interrupted(m.id, a, t, note); // (the player's hit ended it)
          else {
            this.att.delete(m.id); // (an abort — a blocked portal included: earns nothing)
            this.failed(m.id);
          }
        } else if (t - a.startT > this.pendingMax) {
          this.att.delete(m.id); // (it never reached its strike: earns nothing)
          this.failed(m.id);
        }
      }
      this.prev.set(m.id, { seq: m.seq, seqT: m.seqT });
    }
    // (the no-free-kills clock) a member with no strike of any kind, within its clock's bound: accounted for
    for (const m of living) {
      const run = m.noStrike ? (this.noStrikeRun.get(m.id) ?? 0) + (t - (this.lastT ?? t)) : 0;
      this.noStrikeRun.set(m.id, run);
      if (m.noStrike && run <= PHANTOM_AI.perchPhaseOut + DT_EPS + 1 / 60) busy = true;
    }
    if (busy) this.lastEnd = t;
    // (an attempt not yet decided — pending, or struck with its timer held — holds the scoring: its time is judged when it ends)
    const pending = this.undecided().length > 0;
    const seen = living.some((m) => m.sees && !m.held);
    if (!living.length || !this.started || !seen || !playerGrounded) {
      // (the player out of their sight or off the ground: a boundary at the last frame that counted)
      if (this.counting) this.boundary(this.lastT ?? t, note, living);
      this.counting = false;
      this.started = living.length > 0;
      this.size = living.length;
      this.restart(t);
      return;
    }
    this.counting = true;
    this.size = living.length;
    if (busy) {
      this.loneCd = null;
      return;
    }
    if (this.size === 1 && this.loneCd === null && t > this.lastEnd) this.loneCd = living[0].cooldown; // (its ACTUAL cooldown as the interval starts)
    if (!pending) this.score(t - this.lastEnd, note);
  }

  /** an attempt the player's hit ended: it qualifies (the gap it closes is scored) and the interval restarts at its end */
  private interrupted(id: number, a: Attempt, t: number, note: string): void {
    this.score(a.startT - this.lastEnd, note);
    this.qualified(id, a.startT);
    this.att.delete(id);
    this.lastEnd = Math.max(this.lastEnd, t);
    this.loneCd = null;
  }

  /** the end of a run: a gap still open is scored (up to the start of an attempt still pending); held intervals likewise */
  finish(note = ''): void {
    const startOf = (id: number) => this.att.get(id)?.startT ?? this.t;
    for (const h of this.held) this.score(Math.min(...[...h.open].map(startOf), h.until) - h.lastEnd, h.note, h.size, h.loneCd);
    this.held = [];
    if (!this.started) return;
    const pend = [...this.att.values()].filter((a) => a.state === 'pending').map((a) => a.startT);
    this.score((pend.length ? Math.min(...pend) : this.t) - this.lastEnd, note);
  }
}
