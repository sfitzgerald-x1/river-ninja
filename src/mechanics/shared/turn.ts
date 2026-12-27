// THE SHARED TURN (the Mechanics Lead's ruling, 2026-12-22): he reads ONE attack at a time, as against one boss with several
// bodies. In a battle that configures it, from the start of any member's warning until its hit is over (a spell's or a
// shuriken's flight included) no other member begins one; then `gap` seconds of pause. The longest waiter goes next.
//
// This file knows no class and no world. A Squad holds one (`squad.turn`; null = no shared turn: every class as ever).
//   ask       the LAST check before a warning, after the class's own cooldown, range and sight. False: ask again next step
//   begin     the warning starts. A combo is ONE turn: its first warning to its last swing
//   end       the hit is over, called off or interrupted: the pause runs from here
//   mayPress  every step while he is, or would come, within pressing range on foot: may he? False: hold off, or back away
// HOW A BATTLE OPENS (`open`) and WHO STANDS BY (`hold`) are told to it by the battle's runner; without them nothing here differs.
// AN ANSWER to the player's blows is not dropped but OWED (ask with `owed`): the front of the queue, with its full warning.
// TWO LANES (`TurnSpec.lanes`, the garden): the BLADES (everyone else) and the FAR lane (arrows, her lights) have one warning open each, and no two hits of
// different enemies land within `sep` s of each other. All of it is reckoned as an attack is asked for, from what is known then: a hit lands no sooner than
// its warning is over (`due`) and no later than `latest`. Without `lanes` there is one lane, and every answer is what it was.
// THE CASTER'S SHARE (`farShare`): of any two far turns running one is his, whenever he asks for it. AN ENTRANCE stops the clocks (`pause`, `resume`).
// A TIDE'S BOWS AND THE POSTED TAKE TURNS (`farTide`): of the far lane's other turns, the side that did not have the last one goes first, if one of it asks.
// A WAVE (`mayWave`, `beginWave`, `endWave`) is no turn of a lane: it begins only while neither has a warning open, and until it is over nobody else begins one. As it
// breaks it counts as a hit in both lanes: nothing else lands within `sep` s of it.
import { FIXED_DT } from '../../core/contract';

export interface TurnSpec {
  /** s between the end of one attack and the next warning. */
  gap: number;
  /** At most `max` members on foot within `within` m of the player by their own steps. */
  pressing?: { max: number; within: number };
  /** Two lanes instead of one. Absent = one. */
  lanes?: TurnLanes;
}
export interface TurnLanes {
  /** the members (ids) whose attacks go in the far lane; everyone else's go in the blades' */
  readonly far: readonly number[];
  /** s between any two hits of different enemies (absent: TURN.laneSepSec) */
  readonly sep?: number;
  /** s between the end of a far attack that was let go and the far lane's next warning (absent: the battle's `gap`). One called off before its
   *  warning ran, which has hit nobody, is followed by the battle's `gap` as ever: a draw he broke by ducking away is taken up again at once. */
  readonly gap?: number;
}
/** Battle.opening, as far as the turn goes. */
export interface TurnOpening {
  quiet: number;
  first?: number;
  alone: number;
}

export const TURN = {
  /** s a waiter may stop asking (he lost sight for a moment, stepped out of range) without losing his place in the queue. */
  lapse: 0.5,
  /** s a member keeps his place near the player without having had a turn, while another wants it. */
  pressFor: 6,
  /** m beyond `within` at which one who backs away is out, and his place free (not on the line itself: a knock would bring him back in). */
  clear: 0.5,
  /** s without getting farther away after which one told to back away no longer fills his place: the player keeps after him. */
  backAway: 3,
  /** the pressing limit until an opening's `alone`, whatever the battle's own says. */
  alone: { max: 1, within: 6 },
  /** (two lanes) s between any two hits of different enemies, whichever lane they come from. */
  laneSepSec: 1.0,
  /** (acts) so many press him, the act's keeper among them, where the battle itself names no `pressing`. */
  pressing: { max: 4, within: 6 },
  /** (nearFirst) s one who was given a place over a far holder keeps it against the same rule, and the one who gave his up cannot take one by it. */
  nearKeep: 1.5,
  /** (nearFirst) m within which a far holder who is coming nearer keeps his place: he is there in half a second. */
  nearOnWay: 8,
  /** (thereFirst) after so many turns of the blades' lane running that went to one who stands there, the next goes by the old order (owed, then waiting). */
  thereTurns: 2,
  /** (farShare) s the caster may be let begin and not do so (a rule of his class refuses him) before the others of the far lane have the next turn after all. */
  farShareFor: 0.5,
  /** (acts) m from him where a red without a place holds off. */
  ring: { min: 8, max: 12 },
  /** (setFodderView) s with ALL living fodder outside the player's picture before one of them, behind him, may open a warning. */
  behindGraceSec: 3.0,
  /** (setFodderView) s of warning at the least when one of the fodder opens it from outside the player's picture. */
  behindWarningSec: 0.8,
  /** s between two first attacks begun from outside his picture without that wait (ask's `arriving`): not a volley from his back */
  arrivalEverySec: 4.0,
  /** (setCloseQuarters) m beyond the ring (`within` + `clear`) from which a holder is clearly not there, and yields to one who is. Not the line itself:
   *  two who stand either side of it would swap the place with every step. */
  closeFarBy: 2,
} as const;

const EPS = 1e-9;
interface Waiter {
  /** ready, and refused a turn or a place near him, since */
  since: number;
  last: number;
  /** the step he last asked for a turn (−∞: only for a place) */
  asked: number;
  owed: boolean;
  /** s of warning before the attack he asks for */
  warning: number;
  /** (ask's `arriving`) this bid is his first attack as he comes in */
  arriving?: boolean;
  /** (mayPress) his distance from the player when he was last refused a place */
  dist?: number;
}
/** One queue, one open warning. */
interface Lane {
  /** `due`: its first hit lands no sooner; `latest`: its last no later */
  /** `out`: he began it from outside the player's picture (`beganUnseen`) */
  holder: { id: number; due: number; latest: number; out: boolean } | null;
  freeAt: number;
  /** Who may begin in this step: settled from the step before, so the order of updates decides nothing. */
  next: number | null;
  /** when the last attack that may have hit was over, and whose it was */
  overAt: number;
  overBy: number;
  /** (setFodderView) since when ALL living fodder of THIS lane are outside the player's picture (null: one is in it, or none are out) */
  allOutSince: number | null;
}
const NO_TIDE: ReadonlySet<number> = new Set();
const newLane = (): Lane => ({ holder: null, freeAt: -Infinity, next: null, overAt: -Infinity, overBy: NaN, allOutSince: null });
/** What there is only with two lanes. */
interface Far {
  lane: Lane;
  ids: ReadonlySet<number>;
  sep: number;
  /** (TurnLanes.gap) the far lane's own pause after an attack that was let go */
  gap: number;
  /** the lane whose next one is kept waiting by the other lane alone, since when, and the last step it was so: the other begins nothing meanwhile */
  starved: { lane: Lane; since: number; at: number } | null;
  /** (farShare) who has every second turn of the lane, if he asks; null: nobody */
  caster: number | null;
  /** whose the lane's last turn was */
  lastBy: number | null;
  /** since when the caster could have begun and has not (null: he could not yet, or somebody has begun since) */
  letAt: number | null;
  /** (farTide) the far lane's members who came with a tide; empty: nobody takes turns by side */
  tide: ReadonlySet<number>;
  /** (farTide) which side had the lane's last turn that was not the caster's: a tide's bow, or one of the others (null: none yet) */
  lastSide: 'tide' | 'post' | null;
  /** (farTide) since when each tide's bow could have begun by her side's turn and has not (absent: she could not yet, or somebody has begun since) */
  tideLetAt: Map<number, number>;
}
interface Opening {
  quietTo: number;
  aloneTo: number;
  /** whose the first turn is (null: nobody's in particular, or it has been had) */
  first: number | null;
  /** he is gone, and nobody has had it: it is the longest warning's */
  longest: boolean;
}
interface Place {
  since: number;
  last: number;
  served: boolean;
  /** told to back away: when he last got farther off (NaN: he has not been told) */
  leaving: number;
  far: number;
  /** m from the player when he last asked. */
  dist: number;
  /** he came nearer between his last two asks. */
  closing: boolean;
  /** (nearFirst) when he was given this place over a far holder; -Infinity: he was not. */
  over: number;
}

export class SharedTurn {
  private readonly blades: Lane = newLane();
  /** (openBlades) the blades' further lanes; none: there is one, as everywhere but the drill yard. */
  private more: Lane[] = [];
  /** (openBlades; kept: asked every step) the blades' lanes by when each is free, and who has been chosen in this step */
  private readonly byReady: Lane[] = [];
  private readonly chosen: number[] = [];
  /** the blades' lanes, and all lanes (kept as arrays: asked every step) */
  private bladeLanes: Lane[] = [this.blades];
  private all: Lane[] = [this.blades];
  /** (openBlades, bladeAt) where each blade stood from the player when the runner last said so */
  private readonly sides = new Map<number, { x: number; z: number }>();
  private readonly far: Far | null;
  private readonly waiters = new Map<number, Waiter>();
  private readonly places = new Map<number, Place>();
  /** (nearFirst) a place held from beyond `within` and not yet served gives way to one who asks from within it. */
  private near = false;
  /** (thereFirst) of those who ask the blades' lane, one who holds a pressing place within reach goes before one who does not. */
  private there = false;
  /** (thereFirst) how many turns of the blades' lane running have gone to one who stood there. */
  private thereRun = 0;
  /** (nearFirst) who gave his place up to a nearer one, and when. */
  private readonly ousted = new Map<number, number>();
  private stepAt = -Infinity;
  /** (acts: `stage`) the act's keeper, and the reds who begin nothing without a place near him; null: there are no acts */
  private keeper: number | null = null;
  private ringed: ReadonlySet<number> | null = null;
  private close = false;
  /** (acts: `stage`) the act's own pressing limit; null: the battle's */
  private press: { max: number; within: number } | null = null;
  /** whose wave runs, and until when at the latest; null: none has begun, or it was ended */
  private wave: { id: number; until: number } | null = null;
  /** `overran`: turns that no one ended by `latest`; `clashes`: a begin while another held the turn (of its lane), or a wave begun over an open turn or another wave. Both must stay 0. */
  readonly stats = { turns: 0, overran: 0, clashes: 0 };

  private opening: Opening | null = null;
  /** Who is in the player's view (read only during an opening). */
  private inView: ReadonlySet<number> = new Set();
  /** Who may neither begin nor press, and until when. */
  private readonly held = new Map<number, number>();
  /** (pause) since when all clocks stand; null: they run */
  private pausedAt: number | null = null;
  /** (resume) nobody begins anything before this */
  private quietTo = -Infinity;
  /** (setBladesHold) the player's hands are busy: no blade begins */
  private bladesHeld = false;
  /** (mayTick) a burn tick that was held back: whose, when it last asked, and when it can land as things stand */
  private tickWaits: { id: number; at: number; clearAt: number } | null = null;
  /** (setFodderView) the fodder outside the player's picture */
  private fodderOut = new Set<number>();
  /** (ask's `arriving`) who has begun a turn once: his arrival is over */
  private begun = new Set<number>();
  /** (ask's `arriving`) when the last attack began that came from outside his picture without the wait */
  private arrivedAt = -Infinity;

  constructor(readonly spec: TurnSpec) {
    const l = spec.lanes;
    this.far = l ? { lane: newLane(), ids: new Set(l.far), sep: l.sep ?? TURN.laneSepSec, gap: l.gap ?? spec.gap, starved: null, caster: null, lastBy: null, letAt: null, tide: NO_TIDE, lastSide: null, tideLetAt: new Map() } : null;
    this.relane();
  }
  /** The lane he holds or is next in. With one blades' lane that is his own; with more (openBlades) the one he holds, or else the one he is next in. */
  private laneOf(id: number): Lane {
    if (this.far?.ids.has(id)) return this.far.lane;
    if (this.more.length) {
      for (const l of this.bladeLanes) if (l.holder?.id === id) return l;
      for (const l of this.bladeLanes) if (l.next === id) return l;
    }
    return this.blades;
  }
  /** The lane his waiting and his view are kept in: the far lane, or the (first) blades'. */
  private home(id: number): Lane {
    return this.far?.ids.has(id) ? this.far.lane : this.blades;
  }
  private relane(): void {
    this.bladeLanes = [this.blades, ...this.more];
    this.all = this.far ? [...this.bladeLanes, this.far.lane] : [...this.bladeLanes];
  }
  private unnext(id: number): void {
    const lane = this.laneOf(id);
    if (lane.next === id) lane.next = null;
  }

  /** ACTS (the battle's runner, every step): `keeper` is the act's own and may always press, one of the limit's places being his; those of `reds` begin
   *  only from a place near the player (but for an answer that is owed), and hold off in the ring without one. `press`: at most so many press in this act (absent: as the battle says). */
  stage(keeper: number | null, reds: ReadonlySet<number>, press?: number): void {
    if (press !== this.press?.max) this.press = press === undefined ? null : { within: (this.spec.pressing ?? TURN.pressing).within, max: press };
    this.keeper = keeper;
    this.ringed = reds;
    if (keeper !== null) this.places.delete(keeper); // (his is set aside, not counted)
  }
  /** (two lanes) THE CASTER'S SHARE (the battle's runner, every step): after a far turn of anybody else's the next one is `casterId`'s as soon as he asks, before
   *  every other waiter. While he does not ask the others go on as ever. Null: nobody has such a share (he is down, or it is not his act). */
  farShare(casterId: number | null): void {
    if (!this.far || this.far.caster === casterId || (casterId !== null && !this.far.ids.has(casterId))) return;
    this.far.caster = casterId;
    this.far.letAt = null;
  }
  /** Is the far lane's next turn this one's by his share, now? */
  farDue(id: number, now: number): boolean {
    const f = this.far;
    return !!f && f.caster === id && f.lastBy !== null && f.lastBy !== id && (f.letAt === null || now - f.letAt <= TURN.farShareFor + EPS);
  }
  /** NEAR BEFORE FAR (the battle's runner, as an act with tides opens; false again as it closes): a pressing place is for somebody within reach. One who
   *  asks from beyond the limit's `within` still gets a free place, but keeps it unserved only until somebody within it asks and none is free: then the far
   *  one who has held his longest gives it up, and the near one has it in the same step. Nobody who holds the turn, has had it, or has been told to back
   *  away loses anything by this; the keeper's place and an opening's one place are not touched. NO TO AND FRO: a place given this way is safe from the
   *  rule for `TURN.nearKeep`, and he who gave his up takes none by it in that time. ONE ON HIS WAY IN KEEPS HIS: a far holder within `TURN.nearOnWay`
   *  who is coming nearer does not give way. Off (every battle without tides): nothing changes. */
  nearFirst(on: boolean): void {
    this.near = on;
    if (!on) this.ousted.clear();
  }
  /** WHO STANDS THERE GOES FIRST (the drill yard's runner; the Lead, 26 Dec): the blades' lane has one queue for the cut of a man at arm's length and for
   *  the star of one who throws from the ring, and the queue is by waiting. With eight throwers who have waited since the alarm, twelve of thirteen turns
   *  went to stars from 10 to 12 m while bandits stood 1.4 m from him, asked every step and were never let (the Enemies coder's `lens8`, the yard's well,
   *  facing east). On: of those who ask the blades' lane, one who HOLDS A PRESSING PLACE FROM WITHIN THE LIMIT'S `within`, and has not been told to back away,
   *  goes before one who does not, the owed included. A PREFERENCE, NOT A PROMISE, AND THE OTHERS KEEP A SHARE: after `TURN.thereTurns` such turns running
   *  the next goes by the old order (the owed, then the longest waiter, whoever stands where) until one who does not stand there has had it. Nobody attacks more often for this, no warning is shorter and the lanes' second is kept: only WHO is
   *  next changes. An opening's first turn, the far lane and its sides are not touched. Off (every battle but the yard's): nothing changes, step for step. */
  thereFirst(on: boolean): void {
    this.there = on;
    this.thereRun = 0;
  }
  /** Does he hold one of the pressing places now, and is he not on his way out of it? READ-ONLY, for a count or a row that wants to tell a man with a place from
   *  one who merely stands near (`mayPress` asks FOR a place and may grant one or make room; this never changes anything). One who is leaving still takes up
   *  room but may no longer press: false. An act's keeper has one whenever `mayPress` would let him (not in an opening that is one man's alone).
   *  With no pressing limit in force nobody holds a place: false. Ask it of the living only: an abandoned entry lasts two steps. */
  hasPlace(id: number, now: number): boolean {
    const P = this.limit(now);
    if (!P) return false;
    if (this.keeper !== null && id === this.keeper && P !== TURN.alone) return true;
    const p = this.places.get(id);
    return !!p && Number.isNaN(p.leaving);
  }
  private isThere(id: number, now: number): boolean {
    const p = this.places.get(id), P = this.limit(now);
    return !!p && !!P && Number.isNaN(p.leaving) && p.dist <= P.within + EPS;
  }
  /** SEVERAL BLADES AT ONCE (the drill yard's runner; the user, 26 Dec: "more than four attack at once"; the captain: up to three): `n` blades' lanes, 1 to 3.
   *  As many blades' warnings and one far one may then be open at the same moment. Everything else holds as it did: each lane opens one warning at a time, in
   *  the one queue's order (the lane that is free soonest has the first choice, the next one the next in line); the pause after an attack is each lane's own;
   *  any two hits of different enemies keep the lanes' `sep`, whichever lanes they come from, so two blades never land together; nobody holds two lanes; the
   *  fodder's picture, the opening, a wave, a pause and a burn tick go for every lane as for the first. A FAR ASKER KEPT WAITING BY THE BLADES ALONE HAS THE NEXT
   *  WORD before any blade (`apart`), so the bows keep their share however many blades ask. OF THOSE WHO MAY BE OPEN TOGETHER THE LATER COMES FROM ANOTHER
   *  SIDE where one asks from there (`bladeAt`): a preference among those who ask, after `thereFirst` and before the owed. A class asks `mine`, not `current`,
   *  whether the turn is his to end. Needs two lanes (a far lane, be it empty). One (every battle but the yard's): nothing changes, step for step. */
  openBlades(n: number): void {
    const want = this.far ? Math.max(1, Math.min(3, Math.floor(n))) : 1;
    while (this.more.length > want - 1) {
      const l = this.more[this.more.length - 1];
      if (l.holder) this.end(l.holder.id, this.stepAt);
      this.more.pop();
      this.relane();
    }
    while (this.more.length < want - 1) this.more.push(newLane());
    if (want === 1) this.sides.clear();
    this.relane();
  }
  /** (openBlades) Where this blade stands from the player, on the ground (the runner, each step, for those who fight): only its direction is read. */
  bladeAt(id: number, dx: number, dz: number): void {
    if (!this.more.length || this.far?.ids.has(id)) return;
    const at = this.sides.get(id);
    if (at) [at.x, at.z] = [dx, dz];
    else this.sides.set(id, { x: dx, z: dz });
  }
  /** (two lanes) A TIDE'S BOWS AND THE POSTED TAKE TURNS (the battle's runner, as an act with tides opens, and with nobody as it closes or the battle starts over;
   *  the captain, 26 Dec: of spring's 94 far warnings 90 were the walk's nine posted archers', and a tide's bow got one shot in twenty). `ids`: the far lane's members
   *  who came with a tide. They are ONE side, however many of them are up, and everybody else of the lane but the caster is the other. Of two who ask, the one whose
   *  side did not have the lane's last turn goes first; the caster's share comes before both and counts for neither. Only who begins NEXT is decided here: the
   *  lane's pause, its second from the blades and a warning that is open are what they were, so he faces no more arrows than before. A bow who does not ask (no
   *  line), or is passed over as outside his picture, holds nothing: the other side simply goes on. One who is let begin and does not within `farShareFor` s (a rule
   *  of her class refuses her) goes to the back until somebody has begun: another bow of her tide first, then the others. Never called, or called with nobody: every answer is what it was. */
  farTide(ids: Iterable<number>): void {
    if (!this.far) return;
    const tide = new Set<number>();
    for (const id of ids) if (this.far.ids.has(id) && id !== this.far.caster) tide.add(id);
    if (tide.size === this.far.tide.size && [...tide].every((id) => this.far!.tide.has(id))) return;
    this.far.tide = tide.size ? tide : NO_TIDE;
    this.far.lastSide = null;
    this.far.tideLetAt.clear();
  }
  /** (farTide) Is the far lane's next turn this one's SIDE's, now? null: nobody takes turns by side (no tide's bow in the lane), or he is the caster. */
  private sideFirst(id: number, now: number): boolean | null {
    const f = this.far;
    if (!f || !f.tide.size || id === f.caster || !f.ids.has(id)) return null;
    if (f.tide.has(id)) return f.lastSide !== 'tide' && !this.tideLapsed(id, now);
    return f.lastSide === 'tide';
  }
  /** (farTide) Was this tide's bow let begin by her side's turn more than `farShareFor` s ago, and has not begun? */
  private tideLapsed(id: number, now: number): boolean {
    const at = this.far?.tideLetAt.get(id);
    return at !== undefined && now - at > TURN.farShareFor + EPS;
  }

  /** May this one's wave (the Sorceress's petals) begin now? Not while a warning is open in either lane or another wave runs. */
  mayWave(id: number, now: number): boolean {
    if (this.pausedAt !== null) return false;
    this.step(now);
    return !this.isHeld(id, now) && now >= this.quietTo - EPS && !this.bladeOpen() && !this.far?.lane.holder && !this.waving(now);
  }
  /** It begins: nobody else begins anything until `endWave`, or `until` at the latest. (Begun where `mayWave` would have said no, it is a clash.) */
  beginWave(id: number, until: number): void {
    if (this.bladeOpen() || this.far?.lane.holder || this.waving(this.stepAt)) this.stats.clashes++;
    this.wave = { id, until };
  }
  /** It breaks, at `now`: to both lanes that was a hit of hers, and the next one lands `sep` s later at the soonest. */
  endWave(id: number, now = this.stepAt): void {
    if (this.wave?.id !== id) return;
    this.wave = null;
    for (const lane of this.all) {
      lane.overAt = now;
      lane.overBy = id;
    }
  }
  private waving(now: number): boolean {
    return this.wave !== null && now < this.wave.until - EPS;
  }

  /** AN ENTRANCE BEGINS (enemies/battle.ts holdEntrance): every open turn is over, nobody begins or presses, and all clocks stand until `resume`. */
  pause(now: number): void {
    if (this.pausedAt !== null) return;
    for (const lane of this.all) {
      if (lane.holder) this.end(lane.holder.id, now);
      lane.allOutSince = null;
    }
    this.wave = null;
    this.fodderOut.clear();
    this.pausedAt = now;
  }
  /** It is over: every clock goes on from where it stood (but `hold`, which names a time), and nobody begins anything before `quietTo`. */
  resume(now: number, quietTo = now): void {
    this.quietTo = quietTo;
    if (this.pausedAt === null) return;
    const s = Math.max(0, now - this.pausedAt);
    this.pausedAt = null;
    this.stepAt += s;
    for (const lane of this.all) {
      lane.freeAt += s;
      lane.overAt += s;
    }
    for (const w of this.waiters.values()) {
      w.since += s;
      w.last += s;
      w.asked += s;
    }
    for (const p of this.places.values()) {
      p.since += s;
      p.last += s;
      p.leaving += s;
      p.over += s;
    }
    for (const [id, at] of this.ousted) this.ousted.set(id, at + s);
    if (this.opening) {
      this.opening.quietTo += s;
      this.opening.aloneTo += s;
    }
    if (this.far?.starved) {
      this.far.starved.since += s;
      this.far.starved.at += s;
    }
    if (this.far && this.far.letAt !== null) this.far.letAt += s;
    if (this.far) for (const [id, at] of this.far.tideLetAt) this.far.tideLetAt.set(id, at + s);
  }

  /** Where this one holds off, m from the player; null: he has a place, or nobody has told him of a ring. */
  ring(id: number): { readonly min: number; readonly max: number } | null {
    return this.ringed?.has(id) && !this.places.has(id) ? TURN.ring : null;
  }

  /** The battle begins now: the quiet, the first turn, and one at a time near him. */
  open(now: number, o: TurnOpening): void {
    this.opening = { quietTo: now + o.quiet, aloneTo: now + o.alone, first: o.first ?? null, longest: false };
    this.inView = new Set();
    this.places.clear();
    this.ousted.clear();
    this.blades.next = null;
    for (const l of this.more) l.next = null;
    if (this.far) this.far.lane.next = null;
  }
  /** Whoever was to have the first turn is down, or was hurt as it began: while nobody has had it, it is the longest warning's in the
   *  player's view. (Hurt, he may still be the one with the longest warning, and go first after all.) */
  passFirst(): void {
    if (this.opening && this.opening.first !== null) Object.assign(this.opening, { first: null, longest: true });
  }
  /** Who is in the player's view now: handed over every step of an opening. */
  look(inView: ReadonlySet<number>): void {
    this.inView = inView;
  }
  /** `id` neither begins nor presses before `until` (Infinity: until told otherwise), and stands in no queue. */
  hold(id: number, until: number): void {
    this.held.set(id, until);
    this.waiters.delete(id);
    this.places.delete(id);
    this.unnext(id);
  }
  /** CLOSE QUARTERS (the battle's runner, every step it is so; the Lead, 25 Dec): he stands where nobody can back away from him (autumn's pagoda: its rooms,
   *  balcony and stairs). There a place is for one who can use it now:
   *  - a free place goes first to a waiter who stands AT THE RING (`dist <= within + TURN.clear`), the longest waiter among those; only if nobody stands
   *    there, to the longest waiter anywhere, as ever;
   *  - a holder who is clearly not there (`dist > within + TURN.clear + TURN.closeFarBy`) and holds no turn gives his place up when one at the ring waits;
   *  - one told to make room is rid of his place in that step: he has nowhere to back off to.
   *  Nobody's tenure is shortened (`pressFor`, `served`), the limit and the keeper's place stand, and his picture plays no part.
   *  (The Enemies coder's count on the balcony: 92 places went to reds still on the lawn, 64 of whom never bid while they held one, the first bid after
   *  19 s in the middle, while reds within 3 m of him asked 32,785 times and were given a place 28 times; and 170 s of place were spent backing away.)
   *  Off (the default, and wherever the runner does not say so): as ever. */
  setCloseQuarters(on: boolean): void {
    this.close = on;
  }
  /** Is that switch on now? For a class whose own rule goes with it (a ghost goes without a ring place only in close quarters: the Lead, 25 Dec), so that the
   *  runner's one call turns the whole package on and off together. */
  get closeQuarters(): boolean {
    return this.close;
  }
  /** HIS HANDS ARE BUSY (the battle's runner, every step; the Lead, 21f3c3ef, d8f0949d): while he hangs, climbs or pulls himself over, nobody outside the far lane begins a
   *  turn. Does nothing in a battle without a far lane (`!this.far`), so one-lane battles never become a hanging shelter. They keep their places in the queue, and what has begun goes on. */
  setBladesHold(hold: boolean): void {
    this.bladesHeld = hold;
  }
  /** THE LANES' SECOND, FOR A PART OF A BATTLE (the battle's runner, when an act opens; the Lead, 25 Dec): from now on any two hits of different enemies keep `sep` s
   *  from each other where the battle's own `lanes.sep` (or `TURN.laneSepSec`) held until now. null: the battle's own again. The garden is ONE battle with four acts,
   *  so its own number would be spring's too; this one is an act's. It is read by what is asked from now on (`ask`, `mayTick`, `mayRelease`): a turn that has begun
   *  goes on as it was let. Does nothing in a battle without a far lane, and nothing where nobody calls it: the Watch and spring keep their second. */
  setLaneSep(sep: number | null): void {
    if (this.far) this.far.sep = sep ?? this.spec.lanes?.sep ?? TURN.laneSepSec;
  }
  /** THE FAR LANE's PAUSE, FOR A PART OF A BATTLE (as setLaneSep, and called where that is): s after an attack of the far lane that was let go before its next one. null: the battle's own `lanes.gap` again. */
  setLaneGap(gap: number | null): void {
    if (this.far) this.far.gap = gap ?? this.spec.lanes?.gap ?? this.spec.gap;
  }
  /** (setLaneSep) s between any two hits of different enemies as it stands; null: one lane. */
  get laneSep(): number | null {
    return this.far ? this.far.sep : null;
  }
  /** FODDER WARNS ONLY INSIDE THE PLAYER'S PICTURE (the battle's runner, every step, only in a battle that has fodder; Lead ff03c227): which of the living fodder are
   *  outside it (`outOfView`) and which are in it (`inView`). The 3 s clock runs PER LANE: who is outside begins nothing until all living fodder of HIS lane have been
   *  outside for `behindGraceSec`; then only with a warning of `behindWarningSec` or more. */
  setFodderView(outOfView: ReadonlySet<number>, inView: ReadonlySet<number>, now: number): void {
    this.fodderOut.clear();
    for (const id of outOfView) this.fodderOut.add(id);
    const updateLane = (lane: Lane, mine: (id: number) => boolean) => {
      let anyIn = false, anyOut = false;
      for (const id of inView) if (mine(id)) { anyIn = true; break; }
      for (const id of outOfView) if (mine(id)) { anyOut = true; break; }
      if (anyIn || !anyOut) lane.allOutSince = null;
      else lane.allOutSince ??= now;
    };
    if (!this.far) {
      updateLane(this.blades, () => true);
    } else {
      updateLane(this.blades, (id) => !this.far!.ids.has(id));
      updateLane(this.far.lane, (id) => this.far!.ids.has(id));
    }
  }
  /** s of warning this one needs at the least to begin from behind the player now; null: he is not behind him, or may not begin from there yet.
   *  `arriving`: asked for his first attack as he comes in (ask's `arriving`): the long warning at once. */
  behindWarning(id: number, now: number, arriving = false): number | null {
    if (!this.fodderOut.has(id)) return null;
    // (his first attack as he comes in: the long warning without the wait, and no sooner than `arrivalEverySec` after the last one that began so)
    if (arriving && !this.begun.has(id) && now - this.arrivedAt >= TURN.arrivalEverySec - EPS) return TURN.behindWarningSec;
    const since = this.home(id).allOutSince;
    return since !== null && now - since >= TURN.behindGraceSec - EPS ? TURN.behindWarningSec : null;
  }
  /** Is he fodder outside the picture who may not begin with this warning now? */
  private unseen(id: number, now: number, warning: number): boolean {
    return this.fodderOut.has(id) && warning < (this.behindWarning(id, now, this.waiters.get(id)?.arriving) ?? Infinity) - EPS;
  }
  /** The pressing limit in force. */
  limit(now: number): { max: number; within: number } | undefined {
    return this.early(now) ? TURN.alone : (this.press ?? this.spec.pressing ?? (this.ringed ? TURN.pressing : undefined));
  }
  /** The opening, until its `alone` is over. */
  private early(now: number): Opening | null {
    return this.opening && now < this.opening.aloneTo - EPS ? this.opening : null;
  }
  private isHeld(id: number, now: number): boolean {
    const until = this.held.get(id);
    return until !== undefined && now < until - EPS;
  }
  /** Is this one held back now (`hold`: benched by a runner, standing by, just joined)? The test `ask` itself applies; it changes nothing.
   *  (the Lead, 24 Dec: for a class's own queue, so that one whom the runner holds back does not count as waiting ahead of the one who has
   *  the turn. On spring's lawn the bows' holder was refused by her squad's pressure in 286 of her steps in 30 s for benched archers' bids.) */
  heldBack(id: number, now: number): boolean {
    return this.isHeld(id, now);
  }
  /** As far as the opening goes: may this one begin now? */
  private opens(id: number, now: number): boolean {
    if (this.opening && now < this.opening.quietTo - EPS) return false;
    const o = this.early(now);
    return !o || (this.inView.has(id) && (o.first === null || o.first === id));
  }

  /** Who holds the turn (null: nobody). With two lanes the blades' holder, and the far lane's only while they have none: a far attacker who asks whether the
   *  turn is his, in order to end it, is thus told so at the latest when the blade's is over. `holds` answers for either lane. */
  current(): number | null {
    for (const l of this.bladeLanes) if (l.holder) return l.holder.id;
    return this.far?.lane.holder?.id ?? null;
  }
  /** Is the turn his, to end it? What a blade's class asks before `end`. With one blades' lane it is `current() === id`, as ever; with more (openBlades)
   *  `current` names only one of the holders, and each asks for his own lane. */
  mine(id: number): boolean {
    return this.more.length ? this.holds(id) : this.current() === id;
  }
  /** Did the one who holds a turn now begin it from OUTSIDE the player's picture (the runner's own test on that step, `setFodderView`)? What a class asks for its view
   *  while its warning shows (`CharacterView.signHidden`): the mark then hangs at his place even where he stands inside the frame, behind a rack, a wall or a body,
   *  where no edge mark is drawn. False for whoever holds no turn, and in a battle whose runner never tells the turn who is in the picture. */
  beganUnseen(id: number): boolean {
    for (const lane of this.all) if (lane.holder?.id === id) return lane.holder.out;
    return false;
  }
  private bladeOpen(): boolean {
    for (const l of this.bladeLanes) if (l.holder) return true;
    return false;
  }
  holds(id: number): boolean {
    return this.laneOf(id).holder?.id === id;
  }
  /** When the open warning of a lane lands at the soonest (null: none is open). */
  dueAt(lane: 'blade' | 'far'): number | null {
    if (lane === 'far') return this.far?.lane.holder?.due ?? null;
    let due: number | null = null;
    for (const l of this.bladeLanes) if (l.holder && (due === null || l.holder.due < due)) due = l.holder.due;
    return due;
  }
  /** s `id` has been ready and refused (0: he is not waiting). */
  waited(id: number, now: number): number {
    const w = this.waiters.get(id);
    return w && now - w.last <= TURN.lapse + EPS ? now - w.since : 0;
  }
  /** Is `id` asking for a TURN now (on this step or the one before), or holding one? Waiting for a place alone is not bidding. For a runner that
   *  tells `setFodderView` who is in his picture: one who stands in it and asks for nothing (he has no way or no line to the player) must not keep the 3 s
   *  from running for those who do ask from outside it (the drill yard, beside the sanmon). */
  bidding(id: number, now: number): boolean {
    if (this.holds(id)) return true;
    const w = this.waiters.get(id);
    return !!w && now - w.asked <= 2 * FIXED_DT + EPS;
  }

  /** `warning`: s of warning before this attack, never more than until its first hit (read when an opening's first turn goes to the longest, and with two lanes).
   *  `last` (two lanes): s until its last hit is over at the latest. Known, it may begin and be over before the other lane's hit is due; unknown, only after it.
   *  `fromRing` (acts): one of the ring's reds asks for a THROW from where he waits: the place he lacks is not asked of him. Unlike `owed` it puts him
   *  nowhere in the queue but where his waiting does. Absent: as ever.
   *  `arriving` (acts, fodder): his FIRST attack as he comes in need not wait out the 3 s of `setFodderView` if he is outside the player's picture. It needs
   *  the long warning all the same (`behindWarning(id, now, true)`), a place and its turn like anybody's, and has no more right to that turn than his waiting
   *  gives him. Once a member: after his first `begin` it is ignored. And no two such attacks begin within `TURN.arrivalEverySec` of each other,
   *  whoever they are. Absent: as ever. */
  ask(id: number, now: number, owed = false, warning = 0, last = Infinity, fromRing = false, arriving = false): boolean {
    if (this.pausedAt !== null) return false;
    this.step(now);
    if (this.isHeld(id, now)) return false;
    // (`fromRing`: a throw from the ring, where he waits without a place. It needs no place, and has no more right to the turn than anybody's asking.)
    if (!owed && !fromRing && this.ringed?.has(id) && !this.places.has(id)) {
      const q = this.waiters.get(id);
      if (q) q.asked = -Infinity; // (he waits for a place, not for a turn)
      return false;
    }
    const w = this.wait(id, now);
    // (owed only while he still says so: an answer his class has let expire gives up the front of the queue)
    w.owed = owed || (w.owed && w.asked === now);
    w.arriving = arriving && !this.begun.has(id);
    w.asked = now;
    w.warning = warning;
    if (now < this.quietTo - EPS || (this.waving(now) && this.wave!.id !== id)) return false; // (he keeps his place in the queue)
    if (this.bladesHeld && this.far && !this.far.ids.has(id)) return false; // (so does he; one-lane battles never hold)
    if (this.tickFirst(id, now)) return false; // (and he: fire that has waited lands before the next attack begins)
    if (this.unseen(id, now, warning)) return false; // (and he; `pick` passes him over meanwhile, so nobody waits for him)
    const lane = this.laneOf(id);
    if (lane.holder !== null || now < lane.freeAt - EPS || lane.next !== id) return false;
    // (openBlades: whoever was chosen before him in this step, and still asks, begins before him; or the second choice's star would hold the first choice's cut back)
    if (this.more.length && lane !== this.far?.lane) {
      for (const first of this.chosen) {
        if (first === id) break;
        const w1 = this.waiters.get(first);
        if (w1 && !this.holds(first) && now - w1.asked <= 2 * FIXED_DT + EPS) return false;
      }
    }
    if (!this.far) return true;
    const may = this.apart(this.far, lane, id, now, now + warning, now + last);
    if (may && id === this.far.caster) this.far.letAt ??= now;
    if (may && this.far.tide.has(id) && this.far.lastSide !== 'tide' && !this.far.tideLetAt.has(id)) this.far.tideLetAt.set(id, now);
    return may;
  }
  /** (two lanes) Would a first hit at `due` and a last at `latest` keep `sep` s from every other enemy's? Whoever is kept waiting by the other lane alone has the
   *  next word: that lane begins nothing until he has begun, or no longer asks. So neither lane starves the other. */
  private apart(two: Far, lane: Lane, id: number, now: number, due: number, latest: number): boolean {
    const { sep } = two, s = two.starved;
    // (openBlades: a blade's word does not hold a far asker back, and hers is not taken by a blade refused after her; so the bows keep their share)
    const bowFirst = this.more.length > 0, fresh = !!s && now - s.at <= 2 * FIXED_DT + EPS;
    if (s && s.lane !== lane && s.since < now - EPS && fresh && !(bowFirst && lane === two.lane)) return false;
    if (lane.overBy !== id && due < lane.overAt + sep - EPS) return false; // (his own lane's last: that is no fault of the other's)
    let clear = true;
    for (const other of this.all) {
      if (other === lane) continue;
      const h = other.holder;
      if (due >= other.overAt + sep - EPS && (!h || due >= h.latest + sep - EPS || latest <= h.due - sep + EPS)) continue;
      clear = false;
      break;
    }
    if (clear) return true;
    if (s && s.lane === lane && fresh) s.at = now;
    else if (!(bowFirst && fresh && s!.lane === two.lane && lane !== two.lane)) two.starved = { lane, since: now, at: now };
    return false;
  }
  /** A HIT NOBODY HOLDS A TURN FOR (fire on the ground he stands in: its owner's patch asks just before a tick is delivered; the Lead, 25 Dec): may it land
   *  now? With two lanes, not within their second (`sep`) of another enemy's hit: one that has landed in either lane, or one a holder has still to land.
   *  False: it is held back and asked again next step. True: it is taken down as a hit of `id`'s own lane, and the next attack of anybody else keeps its
   *  second from it. It holds no turn, pauses no lane and stands in no queue.
   *  A BURN STAYS A BURN, AND FIRE IS NO SHELTER FROM THE BLADES (the captain): a tick that is held back and could land within that second goes before
   *  the next attack BEGINS (`ask` refuses everybody else meanwhile, for a second at the most; what has begun goes on). So with a blade at him and fire
   *  under him the two take turns, a second apart, and neither stops.
   *  (Summer's tower top: a patch ticks every 1.5 s, and the squad's old spacing answers yes outright wherever a turn exists: the sorcerer's fire and a red
   *  hit him within one second 6 to 12 times a fight.) With one lane: yes, as ever. */
  mayTick(id: number, now: number): boolean {
    const two = this.far;
    if (!two) return true;
    this.step(now);
    let clearAt = -Infinity;
    for (const lane of this.all) {
      if (lane.overBy !== id) clearAt = Math.max(clearAt, lane.overAt + two.sep);
      const h = lane.holder;
      if (h && h.id !== id && now > h.due - two.sep + EPS) clearAt = Math.max(clearAt, h.latest + two.sep);
    }
    if (now < clearAt - EPS) {
      this.tickWaits = { id, at: now, clearAt };
      return false;
    }
    this.tickWaits = null;
    const mine = this.laneOf(id);
    if (now >= mine.overAt - EPS) [mine.overAt, mine.overBy] = [now, id];
    return true;
  }
  /** (mayTick) Does somebody else's burn tick go first: one held back in this step or the last, that can land within the lanes' second? */
  private tickFirst(id: number, now: number): boolean {
    const t = this.tickWaits;
    return !!t && !!this.far && t.id !== id && now - t.at <= 2 * FIXED_DT + EPS && t.clearAt <= now + this.far.sep + EPS;
  }
  /** (two lanes) THE FAR LANE HOLDS ITS RELEASE: may this one, his warning run, let go now of what lands `flight` s from now? False: he holds it, his turn is the
   *  longer for it, and asks again next step. Asked of one who holds no far turn, or with one lane: yes. */
  mayRelease(id: number, now: number, flight = 0): boolean {
    const two = this.far, mine = two?.lane.holder;
    if (!two || !mine || mine.id !== id) return true;
    this.step(now);
    const lands = now + flight;
    let clear = -Infinity, fits = true;
    for (const { holder: blade, overAt } of this.bladeLanes) {
      const c = Math.max(overAt, blade ? blade.latest : -Infinity) + two.sep;
      clear = Math.max(clear, c);
      if (!(lands >= c - EPS || (blade && lands >= overAt + two.sep - EPS && lands <= blade.due - two.sep + EPS))) fits = false;
    }
    if (fits) return true;
    if (clear > mine.due) {
      mine.latest += clear - mine.due;
      mine.due = clear;
    }
    return false;
  }

  /** He cannot ask just now, and keeps his place in the queue all the same. It asks for nothing and stops nobody (the next turn goes to one who asked in
   *  the step before). Called only while a star's flinch or the evasion after it runs, or while he holds back for a volley
   *  (docs/mechanics/star-guard.md, 6), nowhere else. */
  keep(id: number, now: number): void {
    const w = this.waiters.get(id);
    if (w && now - w.last <= TURN.lapse + EPS) w.last = now;
  }
  /** `latest`: when this attack must be over at the latest, its flight included. */
  begin(id: number, now: number, latest: number): void {
    this.step(now);
    const lane = this.laneOf(id), w = this.waiters.get(id);
    if (this.there && lane !== this.far?.lane) this.thereRun = this.isThere(id, now) ? this.thereRun + 1 : 0;
    if (lane.holder && lane.holder.id !== id) this.stats.clashes++;
    // (`out` is settled when the turn is first his: an archer who `begin`s again to stretch the same draw neither loses nor gains it)
    lane.holder = { id, due: w && w.asked === now ? now + w.warning : now, latest, out: lane.holder?.id === id ? lane.holder.out : this.fodderOut.has(id) };
    lane.next = null;
    // (begun from outside his picture before the wait was over: that was an arrival's; the next one keeps its distance in time)
    if (w?.arriving && this.fodderOut.has(id) && this.behindWarning(id, now) === null) this.arrivedAt = now;
    this.waiters.delete(id);
    this.begun.add(id);
    if (this.far?.starved?.lane === lane) this.far.starved = null;
    if (this.far?.lane === lane) {
      this.far.lastBy = id;
      this.far.letAt = null;
      this.far.tideLetAt.clear();
      if (this.far.tide.size && id !== this.far.caster) this.far.lastSide = this.far.tide.has(id) ? 'tide' : 'post';
    }
    this.stats.turns++;
    if (this.opening) Object.assign(this.opening, { first: null, longest: false });
  }

  end(id: number, now: number): void {
    const lane = this.laneOf(id), h = lane.holder;
    if (h?.id !== id) return;
    lane.holder = null;
    const loosed = now >= h.due - EPS;
    lane.freeAt = now + (loosed && this.far?.lane === lane ? this.far.gap : this.spec.gap);
    if (loosed) {
      lane.overAt = now; // (called off before that, it has hit nobody)
      lane.overBy = id;
    }
    const p = this.places.get(id);
    if (p) p.served = true;
  }

  /** He died, was removed or gave the fight up. */
  drop(id: number, now = this.stepAt): void {
    this.end(id, now);
    if (this.waving(now)) this.endWave(id, now); // (one long past `until` is no news)
    this.waiters.delete(id);
    this.places.delete(id);
    this.ousted.delete(id);
    this.sides.delete(id);
    this.begun.delete(id); // (should the id come back, it arrives anew)
    this.unnext(id);
  }

  /** `dist`: his distance from the player now. */
  mayPress(id: number, now: number, dist: number): boolean {
    if (this.pausedAt !== null || this.isHeld(id, now)) return false;
    const P = this.limit(now);
    if (!P) return true;
    this.step(now);
    const first = this.early(now)?.first ?? null;
    if (first !== null && id !== first) {
      this.wait(id, now); // (the one place is his who has the first turn, there or not)
      return false;
    }
    // THE ACT'S KEEPER always may, and one of the places is his (as an opening goes, he is one like the others)
    const kept = this.keeper !== null && P !== TURN.alone;
    if (kept && id === this.keeper) {
      if (this.places.size > P.max - 1) this.makeRoom(now);
      return true;
    }
    const max = kept ? P.max - 1 : P.max;
    const own = this.places.get(id);
    if (own) {
      own.last = now;
      own.closing = dist < own.dist - EPS;
      own.dist = dist;
      if (Number.isNaN(own.leaving)) return true;
      if (this.holds(id)) {
        own.leaving = now; // (he finishes what he has begun, then goes)
        return true;
      }
      if (this.close) {
        this.places.delete(id); // (close quarters: nowhere to back off to)
        return false;
      }
      if (dist > own.far + 0.2) [own.far, own.leaving] = [dist, now];
      if (dist >= P.within + TURN.clear || now - own.leaving > TURN.backAway) this.places.delete(id);
      return false;
    }
    const atRing = this.close && dist <= P.within + TURN.clear + EPS;
    if (atRing && this.places.size >= max) this.yieldFar(P.within + TURN.clear + TURN.closeFarBy);
    if (this.places.size < max && (id === first || this.firstForPlace(id, now, atRing, P.within + TURN.clear))) {
      this.places.set(id, { since: now, last: now, served: false, leaving: NaN, far: 0, dist, closing: false, over: -Infinity });
      return true;
    }
    if (this.near && P !== TURN.alone && this.places.size >= max && dist <= P.within && now - (this.ousted.get(id) ?? -Infinity) >= TURN.nearKeep - EPS && this.farGivesWay(P.within, now)) {
      this.places.set(id, { since: now, last: now, served: false, leaving: NaN, far: 0, dist, closing: false, over: now });
      return true;
    }
    this.wait(id, now).dist = dist;
    // (close quarters: only one who stands at the ring sends a holder off; one who is not there could not take the place he frees)
    if (this.places.size >= max && (!this.close || atRing)) this.makeRoom(now);
    return false;
  }
  /** (nearFirst) The place of one who stands beyond `within`, has not had his turn, holds none and has not been told to back away: his who has held it longest. */
  private farGivesWay(within: number, now: number): boolean {
    let out: number | null = null;
    let since = Infinity;
    for (const [k, p] of this.places) {
      if (p.served || !Number.isNaN(p.leaving) || p.dist <= within || this.holds(k)) continue;
      if (now - p.over < TURN.nearKeep - EPS || (p.closing && p.dist <= TURN.nearOnWay + EPS)) continue;
      if (p.since < since - EPS || (Math.abs(p.since - since) <= EPS && out !== null && k < out)) [out, since] = [k, p.since];
    }
    if (out === null) return false;
    this.places.delete(out);
    this.ousted.set(out, now);
    return true;
  }
  /** No place is free: who has had his turn makes room, the longest there first; else who has stood there long enough. One at a time. */
  private makeRoom(now: number): void {
    if ([...this.places.values()].some((p) => !Number.isNaN(p.leaving))) return;
    let out: Place | null = null;
    for (const [k, p] of this.places) {
      if (this.holds(k) || (!p.served && now - p.since < TURN.pressFor)) continue;
      if (!out || p.since < out.since) out = p;
    }
    if (out) out.leaving = now;
  }

  private wait(id: number, now: number): Waiter {
    let w = this.waiters.get(id);
    if (!w || now - w.last > TURN.lapse + EPS) this.waiters.set(id, (w = { since: now, last: now, asked: -Infinity, owed: false, warning: 0 }));
    w.last = now;
    return w;
  }
  /** (close quarters) The holder farthest beyond `beyond` who holds no turn gives his place up; the keeper has none here to give. One at a time. */
  private yieldFar(beyond: number): void {
    let out: number | null = null, far = beyond + EPS;
    for (const [k, p] of this.places) {
      if (this.holds(k) || !(p.dist > far)) continue;
      out = k;
      far = p.dist;
    }
    if (out !== null) this.places.delete(out);
  }
  /** Nobody who holds no place has waited longer for one. In close quarters (`atRing` of the one who asks; `near` = the ring's edge): one who stands at
   *  the ring goes before one who does not, whatever their waiting. */
  private firstForPlace(id: number, now: number, atRing = false, near = Infinity): boolean {
    const mine = this.waiters.get(id)?.since ?? now;
    for (const [k, w] of this.waiters) {
      if (k === id || this.places.has(k) || w.asked > -Infinity || now - w.last > 2 * FIXED_DT + EPS) continue;
      if (this.close) {
        const his = (w.dist ?? Infinity) <= near + EPS;
        if (his !== atRing) {
          if (his) return false;
          continue;
        }
      }
      if (w.since < mine - EPS || (Math.abs(w.since - mine) <= EPS && k < id)) return false;
    }
    return true;
  }
  /** Once per step, at its first call. */
  private step(now: number): void {
    if (now <= this.stepAt + EPS) return;
    const before = this.stepAt;
    this.stepAt = now;
    this.overrun(this.blades, now);
    for (const l of this.more) this.overrun(l, now);
    if (this.far) this.overrun(this.far.lane, now);
    for (const [id, w] of this.waiters) if (now - w.last > TURN.lapse + EPS) this.waiters.delete(id);
    for (const [id, p] of this.places) if (now - p.last > 2 * FIXED_DT + EPS && !this.holds(id)) this.places.delete(id);
    if (!this.more.length) this.blades.next = this.pick(this.blades, now, before);
    else {
      // (openBlades: the lane that is free soonest has the first choice, the next one the next in line; each from another side than whoever was chosen
      // just before him, or is open, where one asks from there)
      const order = this.byReady, chosen = this.chosen;
      order.length = chosen.length = 0;
      let from: number | null = null, due = -Infinity;
      for (const l of this.bladeLanes) {
        order.push(l);
        if (l.holder && l.holder.due > due) [from, due] = [l.holder.id, l.holder.due];
      }
      order.sort((a, b) => this.readyAt(a, now) - this.readyAt(b, now));
      let none = false;
      for (const l of order) {
        const id = none ? null : this.pick(this.blades, now, before, chosen, from);
        l.next = id;
        if (id === null) none = true;
        else {
          chosen.push(id);
          from = id;
        }
      }
    }
    if (this.far) this.far.lane.next = this.pick(this.far.lane, now, before);
  }
  /** (openBlades) When a blades' lane can open its next warning at the soonest: now, the end of its pause, or (held) not before its holder is over. */
  private readyAt(lane: Lane, now: number): number {
    return lane.holder ? Math.max(lane.holder.latest, now) + 1e6 : Math.max(lane.freeAt, now);
  }
  private overrun(lane: Lane, now: number): void {
    if (!lane.holder || now <= lane.holder.latest + EPS) return;
    this.stats.overran++;
    this.end(lane.holder.id, now);
  }
  /** The next one of a lane: of those who asked in the step before, first the caster whose share is due (far lane), then (an opening that has lost its first) the longest warning, then whose side's turn it is (`farTide`), then the owed, then the longest waiter (the lower id on a tie). */
  private pick(lane: Lane, now: number, before: number, skip: readonly number[] | null = null, awayFrom: number | null = null): number | null {
    let next: number | null = null;
    let best: Waiter | null = null;
    const longest = this.early(now)?.longest ?? false;
    let bestExpired = false;
    let bestSide = false;
    // (thereFirst) the blades' lane only, and not when the others' share is due
    const prefer = this.there && lane === this.blades && this.thereRun < TURN.thereTurns;
    let bestThere = false;
    // (openBlades) the side of whoever is open or about to be in another blades' lane; and nobody who holds a lane, or is next in one, is next in another
    const ref = awayFrom === null ? undefined : this.sides.get(awayFrom);
    const many = this.more.length > 0 && lane === this.blades;
    let bestAway = false;
    for (const [id, w] of this.waiters) {
      if (w.asked < before - EPS || now - w.asked > 2 * FIXED_DT + EPS) continue;
      if (this.far && this.home(id) !== lane) continue;
      if (many && (skip!.includes(id) || this.holds(id))) continue;
      if (!this.opens(id, now) || this.unseen(id, now, w.warning)) continue;
      if (this.farDue(id, now)) return id;
      const expired = (!!this.far && id === this.far.caster && this.far.letAt !== null && now - this.far.letAt > TURN.farShareFor + EPS) || this.tideLapsed(id, now);
      const side = this.far?.lane === lane && this.sideFirst(id, now) === true;
      const longer: number = longest && best ? w.warning - best.warning : 0;
      const there = prefer && this.isThere(id, now);
      const at = ref ? this.sides.get(id) : undefined;
      const away = !!ref && !!at && ref.x * at.x + ref.z * at.z <= 0;
      const earlier: boolean = !best || (expired !== bestExpired ? !expired : Math.abs(longer) > EPS ? longer > 0 : side !== bestSide ? side
        : there !== bestThere ? there : away !== bestAway ? away : w.owed !== best.owed ? w.owed : Math.abs(w.since - best.since) > EPS ? w.since < best.since : id < next!);
      if (earlier) {
        best = w;
        bestExpired = expired;
        bestSide = side;
        bestThere = there;
        bestAway = away;
        next = id;
      }
    }
    return next;
  }
}
