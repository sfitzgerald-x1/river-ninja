// Squad coordination for enemy ninjas: one Squad per groupId PER SIMULATION.
// Squads are looked up through the simulation's PhysicsWorld (one per Sim), so two Sims — or two tests — never share
// token state, even when they run the same Level object.
import type { Box3, Vec3 } from '../../core/math';
import { angleDiff, forwardFromYaw, yawOf } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import type { Actor, SimContext, Solid } from '../../core/contract';
import { earsFor, FLIGHT_KEEP, forgetNoises } from './ears';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { bodyBox } from '../../core/physics';
import { isBossActor } from '../shared/enemy';
import { SharedTurn, TURN } from '../shared/turn';
import { battleOf } from '../shared/battle';
import { memberAtRest } from '../shared/rest';
import { COMBAT, NINJA } from '../shared/tuning';
import { PURSUIT, type NavLink } from './nav';
import { hazardAt, innerSupport, innerSupportAmong, STEER } from './steer';
import { ringRadius, TACTICS } from './tactics';

/** What a squad needs to know about a member. */
export interface SquadMember {
  readonly id: number;
  readonly pos: Vec3;
  alive(): boolean;
}

const TAU = Math.PI * 2;
/** m nearer to its take-off that count as progress for a holder (Squad.requestTakeoff). */
const TAKEOFF_PROGRESS = 0.5;
const R = BODY_SIZE.ninja.radius;
const H = BODY_SIZE.ninja.height;

/** The ring's solids of ONE assignment, and the box they are asked for with (both reused; an assignment is never re-entered). */
const RING_NEAR: Solid[] = [];
const RING_BOX: Box3 = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };

export class Squad {
  readonly members = new Map<number, SquadMember>();
  /** Seconds spent asking for a wall drop. WallWave reports failed choices; the garden consumes each report once. */
  readonly wallRequests = new Map<number, number>();
  /** First step any member saw each fallen member dead (a body's "time of death" for body discovery; any class). */
  private readonly deaths = new WeakMap<object, number>();
  deathTime(member: object, now: number): number {
    let t = this.deaths.get(member);
    if (t === undefined) this.deaths.set(member, (t = now));
    return t;
  }
  /** Bodies of members whose id a fresh member took (E-SLEEP.3: a death frees the id; the corpse stays discoverable). */
  readonly corpses: SquadMember[] = [];
  /** Ids holding a melee token (≤ NINJA.meleeTokens). */
  readonly melee = new Set<number>();
  /** EnemySpawn.ambush: sim time the squad's ambush sprang (once; null = not yet) and where the player stood then. */
  ambushAt: number | null = null;
  /** Where the player stood when the ROAD TRIGGER sprang the ambush (the trigger firing IS the detection: every member it
   *  springs rises ALERT on this point); null for a spring by a blow on a lurker, or not sprung. */
  ambushTarget: Vec3 | null = null;
  /** Where a member noticed or heard him in dense growth, when that is what sprang the ambush (else null): the group looks
   *  for an unseen player there instead of at its road point. */
  ambushSpot: Vec3 | null = null;
  /** THE RESERVE (EnemySpawn.reserve): the last alarm's record — when the first of the group went alert, who holds back, whether
   *  any other member has fought in it and one still is after him, whether they have joined, and the step it was last judged on (once per step for all). */
  reserve: { since: number; held: Set<number>; fought: boolean; on: boolean; joined: boolean; at: number } | null = null;
  /** Ids holding a throw token (≤ NINJA.throwTokens). */
  readonly throwers = new Set<number>();
  /** Ids committed to an up manoeuvre toward the player: the squad's PURSUIT.maxInTransit (two) climb tokens, the third token type. */
  readonly climbers = new Set<number>();
  /** Ids currently circling the player on the ring. */
  readonly ringers = new Set<number>();
  /** Last ring slot handed to each ringer (debug draw, tests). */
  readonly slots = new Map<number, Vec3>();

  /** ONE WARNING AT A TIME (shared/turn.ts), for a group the level names in `battles`; null: the rules below, as ever. With a turn
   *  the attack tokens and the landing spacing step aside: only its holder attacks at all. */
  turn: SharedTurn | null = null;

  /** Members held back unseen (Battle.up). */
  private readonly heldBack = new Set<number>();
  /** Battle.up: may this member, who waits unseen, come now? Asked every step while it waits. Whoever of the group lives and does not
   *  wait is up (hp, not alive(): a white between two portals is). */
  mayRise(ctx: SimContext, id: number): boolean {
    const up = battleOf(ctx.level, this.groupId)?.up;
    if (!up) return true;
    this.heldBack.add(id);
    let on = 0;
    for (const a of ctx.actors) {
      const m = a as Actor & { groupId?: number; hp?(): number };
      if (m.groupId === this.groupId && !this.heldBack.has(m.id) && m.id !== ctx.player?.id && ctx.level.spawns.enemies.some((e) => e.id === m.id) && (m.hp ? m.hp() > 0 : m.alive())) on++;
    }
    if (on >= up.max) return false;
    this.heldBack.delete(id);
    return true;
  }

  constructor(readonly groupId: number) {}

  // ---------------------------------------------------------------- the CELL (squad-held dormancy)
  /**
   * HELD (Actor.canSleep 'hold', `holdNow`): the core Sim skips a held member's update at ANY distance. A cell is held on a step
   * when every living member is ready to be held (a blade: at rest, meter empty, nothing touching it; any other class:
   * HOLD.otherClasses rules) and nothing that could reach a member is inside the cell's WAKE BOX: the player's centre,
   * a player projectile's flight line, a fresh impact noise. Evaluated once per step (cached on the step's time, so
   * every member of the cell gets the same answer that step: a woken cell updates ALL its members that step, in the
   * Sim's actor order). The box is built when the cell is first held and dropped on every wake.
   */
  holdNow(ctx: SimContext): boolean {
    if (ctx.time === this.heldAt) return this.heldVal;
    this.heldAt = ctx.time;
    // the step's context for every member's holdReady / heldTick (whichever class asks first): `lastContext` is THIS step's
    this.observe(ctx);
    this.heldVal = this.computeHeld(ctx);
    if (!this.heldVal) this.wakeBox = null;
    else this.heldSteps++;
    // (the decision advances nobody's clocks: each member that the Sim skips runs its OWN held tick, from its own
    // canSleep, once per step — never a mate's)
    return this.heldVal;
  }
  /** Wake the cell now (a member was hit or touched, an alarm): no member is held again before the next step's test. */
  wake(): void {
    this.wakeBox = null;
    this.wakeNext = true;
    this.heldUp = true;
    this.heldVal = false; // members asked later in THIS step are not held either
  }
  /** Steps on which this cell was held (tests, the caps meter). */
  heldSteps = 0;
  private heldAt = NaN;
  private heldVal = false;
  private wakeNext = false;
  /** The membership size the wake box was built for. */
  private boxMembers = -1;
  /** The cell's wake box while held (world AABB), null when awake. */
  wakeBox: { min: Vec3; max: Vec3 } | null = null;
  /** The cell is not held for something that PASSES (a body that touched it, him or a star of his or a noise in its box), and may be in any step, also when nothing
   *  happens: its members are asked on every step until then (Actor.sleepsOn). Not held for a member who is not ready by himself, it stays so while they sleep. */
  heldUp = false;
  private computeHeld(ctx: SimContext): boolean {
    this.heldUp = false;
    if (!HOLD_SWITCH.on) return false;
    if (this.wakeNext) {
      this.wakeNext = false;
      this.heldUp = true;
      return false;
    }
    if (!this.atRest(ctx.time)) return false;
    // (the WORLD under a held member — a gate, a bar, a seal moving — is each member's own holdReady: its support and
    // its body are re-checked whenever the solids change)
    // a class that cannot be held in the cell: nothing to decide (checked before any member's own test)
    for (const m of this.members.values()) if (m.alive() && typeof (m as unknown as Partial<HoldMember>).holdReady !== 'function') return false;
    // every living member ready (and the box built from them the first time)
    // (rebuilt whenever the membership changed: a member joining a held cell is inside the box it is tested against)
    const build = this.wakeBox === null || this.boxMembers !== this.members.size;
    let box = build ? null : this.wakeBox;
    for (const m of this.members.values()) {
      if (!m.alive()) continue;
      const h = m as unknown as Partial<HoldMember>;
      if (typeof h.holdReady !== 'function' || !h.holdReady()) return false;
      if (build) box = h.growWakeBox!(box);
    }
    if (!box) return false; // no living member: nothing to hold (the Sim's own tiers apply)
    this.wakeBox = box;
    this.boxMembers = this.members.size;
    this.heldUp = true;
    const p = ctx.player;
    if (p && p.alive() && inBox(p.pos, box, 0)) return false;
    const ears = earsFor(ctx);
    ears.tick(ctx.time);
    for (const im of ears.impacts) if (inBox(im.pos, box, 0)) return false;
    if (p)
      for (const f of ears.flights)
        if (f.ownerId === p.id && ctx.time - f.time <= FLIGHT_KEEP && segmentHitsBox(f.pos, f.vel, FLIGHT_KEEP, box, f.kind === 'fireBolt' ? 0 : HOLD.flightFall)) return false;
    this.heldUp = false;
    return true;
  }

  join(m: SquadMember): void {
    const prev = this.members.get(m.id);
    if (prev === m) return;
    if (prev) {
      // a CORPSE keeps being a body to discover; any other previous holder's claims are dropped
      const body = prev as SquadMember & { corpseExpired?: () => boolean };
      if (!prev.alive() && typeof body.corpseExpired === 'function' && !body.corpseExpired()) this.corpses.push(prev);
      this.dropClaims(m.id);
      this.members.delete(m.id);
    }
    this.members.set(m.id, m);
    // boss membership is explicit (every boss class, the legacy shogun included), kept on join and on leave / retire
    const a = m as unknown as Actor;
    const extra = m as unknown as { kind?: string; reportsStirred?: boolean };
    if (isBossActor(a) || extra.kind === 'shogun') this.bosses.add(m.id);
    // members that do not keep the stirred set themselves (every class but the blade): read lazily by atRest()
    if (!extra.reportsStirred) this.others.add(m.id);
  }
  /** A member leaves (removed from the sim: retire, or a predecessor's stale claims): every claim it held is dropped. */
  leave(id: number): void {
    this.dropClaims(id);
    this.members.delete(id);
    // the whole group left (a boss group replaced on resume): the registry forgets this squad, so the fresh members
    // build a new one — exactly as at level load
    if (this.members.size === 0) this.onEmpty?.();
  }
  /**
   * A blade member's step (E-SLEEP.2): the sim's actor list (to drop members removed raw) and the step's time (the
   * mixed-squad read is cached per step); the squad also hears `awareness` events, so a non-blade member's change is
   * seen even while every blade sleeps.
   */
  /**
   * The CONTEXT of the latest step seen (E-SLEEP.4): its `actors` is read afresh at every evaluation — never a kept
   * array, so a sim whose actor array is REPLACED (the game's resume) is read as it is now whenever a member passes the
   * step's context (canSleep(ctx) / update).
   */
  observe(ctx: { readonly actors: readonly unknown[] }): void {
    this.ctxRef = ctx;
  }
  private ctxRef: { readonly actors: readonly unknown[] } | null = null;
  /** The latest step's context the squad was given (E-SLEEP.5: a canSleep() asked without one reads bodies from it). */
  get lastContext(): { readonly actors: readonly unknown[] } | null {
    return this.ctxRef;
  }
  private get actorsRef(): readonly unknown[] | null {
    return this.ctxRef ? this.ctxRef.actors : null;
  }
  /** Projectiles still in flight from members that DIED (their own listeners are gone): cut at the next stand-down. */
  readonly orphans: { alive(): boolean; cut?: () => void; isStuck?: () => boolean }[] = [];
  /** The step the mixed-squad read is cached for (NaN: none). */
  private readAt = NaN;
  private othersRest = true;
  /** Reads of non-blade members' awareness (tests: once per step per squad). */
  othersReads = 0;
  /** Every claim held under `id` (tokens, ring, slash and interval reservations, stirred, boss / other bookkeeping). */
  private dropClaims(id: number): void {
    this.turn?.drop(id);
    this.release(id);
    this.cancelSlash(id);
    this.releaseIntervalsOf(id);
    this.stirred.delete(id);
    this.bosses.delete(id);
    this.others.delete(id);
  }
  /** Set by the registry (squadFor): drop this squad from it once its last member has left. */
  onEmpty: (() => void) | null = null;

  // ---------------------------------------------------------------- activation (E-SLEEP)
  /** Ids of boss members (an escort group): while one is alive, its members never sleep. */
  private readonly bosses = new Set<number>();
  /** Ids of members that do not report to `stirred` themselves (archers, heavies, …): atRest() reads their awareness. */
  private readonly others = new Set<number>();
  /** Does a living boss belong to this squad? */
  hasBoss(): boolean {
    for (const id of this.bosses) if (this.members.get(id)?.alive()) return true;
    return false;
  }
  /** Members whose awareness is not 'unaware' right now (kept by each member as its awareness changes; a death clears
   *  its entry). Read by canSleep(): while any member is stirred, no member of the squad sleeps. */
  private readonly stirred = new Set<number>();
  setStirred(id: number, on: boolean): void {
    if (on) this.stirred.add(id);
    else this.stirred.delete(id);
  }
  /** Is any BLADE member not 'unaware' right now (suspicious, alert, searching)? O(1) — the engagement signal blades keep
   *  (shared anyEngaged); atRest() additionally reads the awareness of other classes. */
  anyStirred(): boolean {
    return this.stirred.size > 0;
  }
  /**
   * E-RESUME: the player died / was resumed — the squad forgets the encounter: its shared knowledge of him (ring
   * centre, slots, surface arrivals, link use, the anti-turtle anchor) and an UNRESOLVED ambush's latch (so its
   * survivors can lie in wait again). Tokens are released by each member as it stands down.
   */
  standDown(): void {
    for (const p of this.orphans) if (p.alive() && !p.isStuck?.()) p.cut?.();
    this.orphans.length = 0;
    this.center = null;
    this.centerTime = -Infinity;
    this.centerRank = -1;
    this.slots.clear();
    this.surfaceArrival.clear();
    this.linkUse.clear();
    this.ambushAt = null;
    this.ambushTarget = null;
    this.ambushSpot = null;
    this.anchor = null;
    this.anchorSince = 0;
    this.trackedAt = -Infinity;
  }
  /**
   * May a member of this squad sleep (Actor.canSleep)? Only while the squad is wholly at rest: nobody stirred, no
   * melee / throw / climb token held, the ambush not sprung, not a boss's escort. O(1), allocation-free.
   */
  atRest(now?: number): boolean {
    if (this.stirred.size !== 0 || this.melee.size !== 0 || this.throwers.size !== 0 || this.climbers.size !== 0 || this.ambushAt !== null) return false;
    if (this.bosses.size !== 0 && this.hasBoss()) return false;
    // MIXED squads and RUNTIME BOSSES (E-SLEEP.3): read directly — nothing has to remember to register. With the step's
    // time (`now`) the read is cached for THAT step only (the first call of a step re-reads); without it every call
    // reads. A non-blade member no longer in the sim is dropped (removed raw); a living boss of any class (bossInfo,
    // or the legacy shogun) in this group — a member or merely in the sim — or a stirred non-blade member keeps the
    // squad awake. Cost: O(non-blade members + actors in the sim).
    if (now !== undefined && now === this.readAt) return this.othersRest;
    this.readAt = now ?? NaN;
    this.othersReads++;
    let rest = true;
    let gone: number[] | null = null;
    for (const id of this.others) {
      const m = this.members.get(id) as (SquadMember & { awareness?: () => string; kind?: string }) | undefined;
      if (!m) continue;
      if (this.actorsRef && !this.actorsRef.includes(m)) {
        (gone ??= []).push(id);
        continue;
      }
      if (!m.alive()) continue;
      // E-SLEEP.5: a non-blade mate lets the group sleep only when it is UNAWARE AND MOTIONLESS (shared memberAtRest:
      // its own atRest() if it publishes one) — an unaware heavy walking home past a sleeper would push it
      if (isBossActor(m as unknown as Actor) || m.kind === 'shogun' || !memberAtRest(m as unknown as Actor)) rest = false;
    }
    if (gone) for (const id of gone) this.leave(id);
    if (rest && this.actorsRef)
      for (const x of this.actorsRef) {
        const a = x as Actor & { groupId?: number; kind?: string };
        if (a.groupId === this.groupId && a.alive() && (isBossActor(a) || a.kind === 'shogun')) {
          rest = false;
          break;
        }
      }
    this.othersRest = rest;
    return rest;
  }

  private prune(set: Set<number>): void {
    for (const id of set) if (!this.members.get(id)?.alive()) set.delete(id);
  }

  /** Take (or keep) a melee token. Tokens are mutually exclusive: taking one gives up the caller's throw token. */
  requestMelee(id: number): boolean {
    if (this.melee.has(id)) return true;
    this.prune(this.melee);
    if (!this.turn && this.melee.size >= NINJA.meleeTokens) return false;
    this.throwers.delete(id);
    this.climbers.delete(id);
    this.melee.add(id);
    this.assignedAt = NaN; // the attackers changed: re-spread the ring at the next call
    this.leaveRing(id);
    return true;
  }

  /** Take (or keep) a throw token. Tokens are mutually exclusive: taking one gives up the caller's melee token. */
  requestThrow(id: number): boolean {
    if (this.throwers.has(id)) return true;
    this.prune(this.throwers);
    if (!this.turn && this.throwers.size >= NINJA.throwTokens) return false;
    this.melee.delete(id);
    this.climbers.delete(id);
    this.throwers.add(id);
    this.leaveRing(id);
    return true;
  }

  /** Take (or keep) one of the squad's climb tokens (`cap`, default PURSUIT.maxInTransit). Exclusive with the attack tokens. */
  requestClimb(id: number, cap = PURSUIT.maxInTransit): boolean {
    if (this.climbers.has(id)) return true;
    this.prune(this.climbers);
    if (this.climbers.size >= cap) return false;
    this.melee.delete(id);
    this.throwers.delete(id);
    this.climbers.add(id);
    this.leaveRing(id);
    return true;
  }
  releaseClimb(id: number): void {
    this.climbers.delete(id);
  }
  /** All pursuit tokens are held by others. */
  pursuersFull(id: number, cap = PURSUIT.maxInTransit): boolean {
    this.prune(this.climbers);
    return !this.climbers.has(id) && this.climbers.size >= cap;
  }
  /**
   * S55: who may APPROACH an up-link take-off this tick — one snapshot per tick, built at the first request from the
   * members' reports of the PREVIOUS tick (`upD` distance to their take-off, `upAt` report time), ranked by distance
   * then id, the top (PURSUIT.maxInTransit − committed climbers). A member not reporting last tick waits one tick.
   */
  private upSnap: { t: number; cap: number; allowed: Set<number> } = { t: NaN, cap: PURSUIT.maxInTransit, allowed: new Set() };
  /**
   * DOUBLE-BUFFERED reports (v4.2 S2): writes of tick T go to `cur`; the first access of a new tick (a read OR a write)
   * rotates cur → prev BEFORE anything is written, so this tick's snapshot always reads the frozen previous tick —
   * whatever the update order of the members.
   */
  private reports = { t: NaN, prevT: NaN, cur: { up: new Map<number, number>(), held: new Set<number>() }, prev: { up: new Map<number, number>(), held: new Set<number>() } };
  private rotate(time: number): void {
    const r = this.reports;
    if (r.t === time) return;
    r.prev = r.cur;
    r.prevT = r.t;
    r.cur = { up: new Map(), held: new Set() };
    r.t = time;
  }
  /** This tick: member `id` approaches an up-link take-off `d` m away. */
  reportApproach(id: number, d: number, time: number): void {
    this.rotate(time);
    this.reports.cur.up.set(id, d);
  }
  /** This tick: member `id` holds a climb token. */
  reportClimbHeld(id: number, time: number): void {
    this.rotate(time);
    this.reports.cur.held.add(id);
  }
  approachAllowed(id: number, time: number, dt: number, cap = PURSUIT.maxInTransit): boolean {
    this.rotate(time);
    if (this.upSnap.t !== time || this.upSnap.cap !== cap) {
      // everything from the SAME frozen tick (the previous one): the approach reports AND who held a climb token then —
      // never the live token set (the live token check at commit time stays)
      const r = this.reports;
      const fresh = time - r.prevT <= 1.5 * dt + 1e-9;
      const cands: { id: number; d: number }[] = [];
      let busy = 0;
      if (fresh) {
        for (const hid of r.prev.held) if (this.members.get(hid)?.alive()) busy++;
        for (const [mid, d] of r.prev.up) if (!r.prev.held.has(mid) && this.members.get(mid)?.alive()) cands.push({ id: mid, d });
      }
      cands.sort((a, b) => a.d - b.d || a.id - b.id);
      const free = Math.max(0, cap - busy);
      this.upSnap = { t: time, cap, allowed: new Set(cands.slice(0, free).map((c) => c.id)) };
    }
    return this.upSnap.allowed.has(id);
  }
  /**
   * TOWER TAKE-OFFS (a lower platform's up links): who asks for each, in order of asking. The first holds it, the others wait.
   * A request lapses unless it is renewed every step, so a launch, a hit or a death gives the take-off up by itself.
   */
  private readonly takeoffs = new Map<number, { link: NavLink; asked: Map<number, number>; holder: number; best: number; since: number }>();
  private takeoffAskers(linkId: number, time: number): Map<number, number> | null {
    const t = this.takeoffs.get(linkId);
    if (!t) return null;
    for (const [id, at] of t.asked) if (time - at > 1.5 * FIXED_DT) t.asked.delete(id);
    if (t.asked.size > 0) return t.asked;
    this.takeoffs.delete(linkId);
    return null;
  }
  /** Ask for (or keep) `link`'s take-off, `d` m away. A holder that neither nears it nor launches goes behind those waiting. */
  requestTakeoff(id: number, link: NavLink, d: number, time: number): boolean {
    const asked = this.takeoffAskers(link.id, time) ?? new Map<number, number>();
    let t = this.takeoffs.get(link.id);
    if (!t) this.takeoffs.set(link.id, (t = { link, asked, holder: id, best: Infinity, since: time }));
    asked.set(id, time); // (a renewed request keeps its place)
    const held = asked.get(t.holder);
    if (held !== undefined && asked.size > 1 && time - t.since >= PURSUIT.takeoffTurn) {
      asked.delete(t.holder);
      asked.set(t.holder, held);
    }
    const first = asked.keys().next().value!;
    if (first !== t.holder) Object.assign(t, { holder: first, best: Infinity, since: time });
    if (first !== id) return false;
    if (d < t.best - TAKEOFF_PROGRESS) Object.assign(t, { best: d, since: time });
    return true;
  }
  /** Does nobody but `id` ask for this take-off? */
  takeoffFree(id: number, linkId: number, time: number): boolean {
    const asked = this.takeoffAskers(linkId, time);
    return !asked || (asked.size === 1 && asked.has(id));
  }
  /** No need to look up a bystander's surface when there are no claims. */
  hasTakeoffs(): boolean {
    return this.takeoffs.size > 0;
  }
  /** A take-off held by another than `id`, on `surface` and within PURSUIT.takeoffClear of `pos`. */
  takeoffHeldNear(id: number, pos: Vec3, surface: number, time: number): NavLink | null {
    for (const [linkId, t] of this.takeoffs) {
      const asked = this.takeoffAskers(linkId, time);
      if (t.link.from !== surface || Math.hypot(t.link.start.x - pos.x, t.link.start.z - pos.z) >= PURSUIT.takeoffClear) continue;
      if (asked && asked.keys().next().value !== id) return t.link;
    }
    return null;
  }
  /** Climb-token holders of the last frozen tick (tests). */
  heldLastTick(): ReadonlySet<number> {
    return this.reports.prev.held;
  }
  /** First arrival time of a squad member on each raised surface (the PURSUIT.surfaceDelay timer). */
  readonly surfaceArrival = new Map<number, number>();
  /** Up links squad-mates committed to recently (link → its start and the commit time): later pursuers prefer others. */
  readonly linkUse = new Map<number, { start: Vec3; time: number }>();
  /** When a gate last called this group (NinjaActor.gateCall: said once for all of them). */
  gateAlarmAt = -Infinity;
  /** Sim time of the squad's last pursuit shout. */
  pursuitShoutAt = -Infinity;
  arrive(surface: number, time: number): void {
    const t = this.surfaceArrival.get(surface);
    if (t === undefined || time - t > 30) this.surfaceArrival.set(surface, time);
  }

  releaseMelee(id: number): void {
    this.melee.delete(id);
    this.assignedAt = NaN;
  }
  releaseThrow(id: number): void {
    this.throwers.delete(id);
  }
  leaveRing(id: number): void {
    this.ringers.delete(id);
    this.slots.delete(id);
    this.held.delete(id); // (a failed search stays cached: re-joining the ring does not buy a fresh full search)
  }
  /** Drop every token / slot `id` holds. */
  release(id: number): void {
    this.releaseMelee(id);
    this.releaseThrow(id);
    this.releaseClimb(id);
    this.leaveRing(id);
  }

  /** Freshest player position any member perceived or shouted (the ring centre), its observation time and source rank. */
  center: Vec3 | null = null;
  centerTime = -Infinity;
  centerRank = -1;
  private assignedAt = NaN;

  /**
   * A member shares a player position OBSERVED at sim time `time` by a source of rank `rank` (enemies/ninja.ts KNOW:
   * sight > hearing > hit estimate > relayed). Older observations are rejected; at equal time a lower rank is too.
   */
  share(pos: Vec3, time: number, rank = 0): void {
    if (time < this.centerTime || (time === this.centerTime && rank < this.centerRank)) return;
    if (this.center && (this.center.x !== pos.x || this.center.y !== pos.y || this.center.z !== pos.z)) this.assignedAt = NaN; // re-spread on the next call
    this.center = { ...pos };
    this.centerTime = time;
    this.centerRank = rank;
  }

  /**
   * Ring slot for member `id` at sim time `time` (null while the squad shares no player position). All ringers are
   * spread evenly round ONE centre — the squad's freshest shared position — at NINJA.ringRadius, leaving a gap where the
   * first melee attacker stands, ordered by current bearing so nobody crosses the circle. Slots are assigned once per
   * step for everyone (and again when a ringer joins mid-step: a membership change).
   */
  ringSlot(id: number, time: number, phys: PhysicsWorld | null = null): Vec3 | null {
    if (!this.center) return null;
    const joined = !this.ringers.has(id);
    this.ringers.add(id);
    if (joined || this.assignedAt !== time) this.assign(time, phys);
    return this.slots.get(id) ?? null;
  }

  /** Per ringer: the bearing (around the centre) and ring it holds, kept while it stays feasible and separated (S34). */
  private readonly held = new Map<number, { yaw: number; outer: boolean }>();
  /** S36: members holding their footing (no legal slot), and failed full searches cached per member. */
  private holds = new Set<number>();
  private wasHolding = new Set<number>();
  private readonly failed = new Map<number, { until: number; cx: number; cy: number; cz: number }>();
  /** Candidate destinations validated (counts the S36 work; tests read it). */
  candidateChecks = 0;
  private budgetAt = NaN;
  private budgetLeft = 0;
  private stepChecks0 = 0;
  /**
   * S47: an unfinished repair search (the step's check budget ran out) resumes where it stopped — pass and candidate —
   * while the centre, the base bearing and the member's own bearing are unchanged; and the member that ran out goes to
   * the back of the next step's queue, so every member gets its turn.
   */
  private readonly cursors = new Map<number, { pass: number; k: number; cx: number; cy: number; cz: number; base: number; mine: number }>();
  private queueAfter: number | null = null;

  /**
   * Ring assignment (TACTICS.exposure). STABLE (S34): a ringer keeps its previous bearing while that bearing is still
   * ≥ ringMinSepDeg from both ACTUAL attackers and from the ringers already placed, and its slot still validates; only
   * invalid slots are repaired. A repair takes, from a bounded set of candidate bearings (every ringBearingStepDeg),
   * the clear, feasible one closest to the ringer's current bearing — inner ring first, else the outer ring
   * (ringRadius + outerRingStep). Every destination is validated (support, solids, hazards) and kept ≥ slotMinDist from
   * every other assigned slot (S32); with no valid candidate the ringer keeps its last valid slot (if it still
   * validates and is clear) or holds where it stands — never an unvalidated point.
   */
  private assign(time: number, phys: PhysicsWorld | null = null): void {
    this.assignedAt = time;
    this.nearCount = -1;
    this.wasHolding = this.holds;
    this.holds = new Set();
    this.prune(this.ringers);
    for (const id of [...this.slots.keys()]) if (!this.ringers.has(id)) this.slots.delete(id);
    for (const id of [...this.held.keys()]) if (!this.ringers.has(id)) this.held.delete(id);
    const center = this.center!;
    const bearing = (p: Vec3) => yawOf({ x: p.x - center.x, y: 0, z: p.z - center.z });
    const atts = [...this.melee].map((m) => this.members.get(m)).filter((m): m is SquadMember => !!m?.alive());
    const ids = [...this.ringers].sort((a, b) => a - b);
    if (ids.length === 0) return;
    const radius = ringRadius();
    const at = (yaw: number, r: number): Vec3 => {
      const f = forwardFromYaw(yaw);
      return { x: center.x + f.x * r, y: center.y, z: center.z + f.z * r };
    };
    if (!TACTICS.exposure) {
      // v2: evenly spread round the centre, leaving a gap where the first melee attacker stands
      const first = this.members.get(ids[0])!;
      const base = atts[0] ? bearing(atts[0].pos) : bearing(first.pos) - Math.PI / (ids.length + 1);
      const rel = (m: number) => ((((bearing(this.members.get(m)!.pos) - base) % TAU) + TAU) % TAU) || TAU;
      const order = ids.sort((a, b) => rel(a) - rel(b) || a - b);
      const placed: Vec3[] = [];
      order.forEach((m, i) => {
        const q = this.feasible(phys, at(base + ((i + 1) * TAU) / (order.length + 1), radius), placed);
        const slot = q ?? this.fallback(phys, m, placed);
        placed.push(slot);
        this.slots.set(m, slot);
      });
      return;
    }
    const sep = (TACTICS.ringMinSepDeg * Math.PI) / 180;
    const attB = atts.map((a) => bearing(a.pos));
    const innerB: number[] = [];
    const outerB: number[] = [];
    const placed: Vec3[] = atts.map((a) => ({ ...a.pos }));
    // inner ring: ≥ ringMinSepDeg from both attackers' bearings (one swipe wedge never catches two); the outer ring is
    // out of reach anyway — it only keeps slotMinDist from the attackers' bodies (in `valid`) and its own spacing
    const clearOf = (y: number, outer: boolean) =>
      (outer || attB.every((b) => Math.abs(angleDiff(y, b)) >= sep - 1e-6)) && (outer ? outerB : innerB).every((b) => Math.abs(angleDiff(y, b)) >= sep - 1e-6);
    const place = (m: number, yaw: number, outer: boolean, slot: Vec3) => {
      (outer ? outerB : innerB).push(yaw);
      placed.push(slot);
      this.slots.set(m, slot);
      this.held.set(m, { yaw, outer });
    };
    const todo: number[] = [];
    // 1. keep: previous bearings that are still clear and feasible
    for (const m of ids) {
      const h = this.held.get(m);
      if (h && clearOf(h.yaw, h.outer)) {
        const q = this.feasible(phys, at(h.yaw, h.outer ? radius + TACTICS.outerRingStep : radius), placed);
        if (q) {
          place(m, h.yaw, h.outer, q);
          continue;
        }
      }
      todo.push(m);
    }
    // 2. repair: the clear, feasible candidate bearing nearest the ringer's current bearing (inner ring first)
    const step = (TACTICS.ringBearingStepDeg * Math.PI) / 180;
    const n = Math.round(TAU / step);
    const base = attB.length ? attB[0] : 0;
    // the repair budget is per STEP (several passes may run in one step when members join or tokens change)
    if (this.budgetAt !== time) {
      this.budgetAt = time;
      this.budgetLeft = TACTICS.ringRepairBudget;
      this.stepChecks0 = this.candidateChecks; // (the empty-ring scan below counts toward this step's checks too)
    }
    // S36: no standable point anywhere round this centre (a pillar, a tower top): everyone holds — no searches at all
    const ringEmpty = !!phys && this.ringEmpty(phys, radius);
    const overBudget = () => this.candidateChecks - this.stepChecks0 >= TACTICS.ringCheckBudget;
    // S47: rotate the queue — start after the member that last ran out of budget
    if (this.queueAfter !== null) {
      const i = todo.indexOf(this.queueAfter);
      if (i >= 0) todo.push(...todo.splice(0, i + 1));
    }
    for (const m of todo) {
      // S36: a member whose last full search found nothing keeps HOLDING its footing for ringFailCache (until the
      // centre moves materially); then at most ringRepairBudget retries per step — the rest hold until a later one
      const fail = this.failed.get(m);
      const c = this.center!;
      // (a member's FIRST search always runs; RETRIES after a failure share the per-step budget)
      if (ringEmpty || overBudget() || (fail && time < fail.until && Math.hypot(fail.cx - c.x, fail.cz - c.z) < 0.5 && Math.abs(fail.cy - c.y) < 0.5) || (fail && this.budgetLeft <= 0)) {
        const slot = this.fallback(phys, m, placed);
        placed.push(slot);
        this.slots.set(m, slot);
        continue;
      }
      if (fail) this.budgetLeft--;
      // slot identity: repair from the bearing it held (a small move), else from where it stands
      const mine = this.held.get(m)?.yaw ?? bearing(this.members.get(m)!.pos);
      let done = false;
      const cands: number[] = [];
      for (let k = 0; k < n; k++) cands.push(base + k * step);
      cands.sort((a, b) => Math.abs(angleDiff(a, mine)) - Math.abs(angleDiff(b, mine)));
      const near = (y: number) => Math.abs(angleDiff(y, mine)) <= (TACTICS.ringRepairArcDeg * Math.PI) / 180;
      // resume an unfinished search (S47) when nothing it depends on has changed
      const cur = this.cursors.get(m);
      const resume = cur && Math.hypot(cur.cx - c.x, cur.cz - c.z) < 0.5 && Math.abs(cur.cy - c.y) < 0.5 && cur.base === base && cur.mine === mine ? cur : null;
      this.cursors.delete(m);
      let stopped: { pass: number; k: number } | null = null;
      // nearby first (inner, then outer at about the same bearing), only then across the circle: a repair is a short
      // move, not a run round the player (S34)
      const passes = [[false, true], [true, true], [false, false], [true, false]] as const;
      for (let pi = resume ? resume.pass : 0; pi < passes.length && !done && !stopped; pi++) {
        const [outer, nearOnly] = passes[pi];
        for (let k = resume && pi === resume.pass ? resume.k : 0; k < cands.length; k++) {
          const y = cands[k];
          if (nearOnly && !near(y)) break;
          if (!nearOnly && near(y)) continue; // (already tried in the near pass)
          if (overBudget()) {
            stopped = { pass: pi, k }; // out of this step's checks: hold; resume here on a later step
            break;
          }
          if (!clearOf(y, outer)) continue;
          const q = this.feasible(phys, at(y, outer ? radius + TACTICS.outerRingStep : radius), placed);
          if (!q) continue;
          place(m, y, outer, q);
          done = true;
          break;
        }
      }
      if (!done && stopped) {
        // out of this step's checks (not a failed search): hold this step, resume the search on a later one
        this.cursors.set(m, { ...stopped, cx: c.x, cy: c.y, cz: c.z, base, mine });
        this.queueAfter = m;
        const slot = this.fallback(phys, m, placed);
        placed.push(slot);
        this.slots.set(m, slot);
      } else if (!done) {
        // 3. no valid bearing: the last valid slot if it still validates and is clear; else hold where it stands
        this.failed.set(m, { until: time + TACTICS.ringFailCache, cx: c.x, cy: c.y, cz: c.z });
        this.held.delete(m);
        const slot = this.fallback(phys, m, placed);
        placed.push(slot);
        this.slots.set(m, slot);
      } else this.failed.delete(m);
    }
  }

  private readonly emptyMemo = new Map<string, boolean>();
  /**
   * True when no standable point exists on either ring round the current centre (36 bearings × the inward march, no
   * occupancy) — memoised per centre, so a squad round a pillar or tower does no repair work until the centre moves.
   */
  private ringEmpty(phys: PhysicsWorld, radius: number): boolean {
    const c = this.center!;
    const key = `${c.x.toFixed(1)},${c.y.toFixed(1)},${c.z.toFixed(1)}`;
    const hit = this.emptyMemo.get(key);
    if (hit !== undefined) return hit;
    let empty = true;
    for (let k = 0; k < 36 && empty; k++) {
      const f = forwardFromYaw((k * TAU) / 36);
      for (const r of [radius, radius + TACTICS.outerRingStep]) {
        if (this.feasible(phys, { x: c.x + f.x * r, y: c.y, z: c.z + f.z * r }, [])) {
          empty = false;
          break;
        }
      }
    }
    if (this.emptyMemo.size > 256) this.emptyMemo.clear();
    this.emptyMemo.set(key, empty);
    return empty;
  }

  /**
   * Last valid slot (revalidated, clear of the others) or a HOLD on the member's current footing (S36: marked in
   * `holds` — a hold is not a destination; the member stays where it is).
   */
  private fallback(phys: PhysicsWorld | null, m: number, placed: Vec3[]): Vec3 {
    const last = this.slots.get(m);
    if (last && !this.wasHolding.has(m)) {
      const q = this.valid(phys, last, placed);
      if (q) return q;
    }
    this.holds.add(m);
    return { ...this.members.get(m)!.pos };
  }

  /** S36: the member has no ring slot — it holds its current footing (its `slots` entry is that footing). */
  isHolding(id: number): boolean {
    return this.holds.has(id);
  }

  /** Static part of `valid` (support, solids, hazards) memoised per x/z/centre height: slots repeat every step. */
  private readonly standMemo = new Map<string, Vec3 | null>();
  /** A standable destination at `q`: support within 1 m of the centre height, body clear of solids and hazards. */
  private valid(phys: PhysicsWorld | null, q: Vec3, placed: Vec3[]): Vec3 | null {
    this.candidateChecks++;
    if (placed.some((o) => Math.hypot(o.x - q.x, o.z - q.z) < TACTICS.slotMinDist && Math.abs(o.y - q.y) < H)) return null;
    if (!phys || !this.center) return q;
    const key = `${q.x.toFixed(3)},${q.z.toFixed(3)},${this.center.y.toFixed(2)}`;
    let memo = this.standMemo.get(key);
    if (memo === undefined) {
      memo = this.stand(phys, q);
      if (this.standMemo.size > 4096) this.standMemo.clear();
      this.standMemo.set(key, memo);
    }
    if (!memo) return null;
    // the memo keeps the support height; the destination is the queried point itself (bearings stay exact)
    const feet: Vec3 = { x: q.x, y: memo.y, z: q.z };
    if (placed.some((o) => Math.hypot(o.x - feet.x, o.z - feet.z) < TACTICS.slotMinDist && Math.abs(o.y - feet.y) < H)) return null;
    return feet;
  }

  /** How many solids of RING_NEAR this assignment goes by (-1: not fetched yet). They are fetched anew in every one. */
  private nearCount = -1;
  /**
   * innerSupport at a place on the ring, below the centre's height + 1 m. With no room round him some 1200 places are tried in one step, five points each, so the
   * solids are asked for once, for the whole ring, and only those whose top is within 1 m of the centre's height: a place that has nothing higher
   * than that under it is refused by `stand` whatever carries it (the height returned is then lower than the true one, and refused as well).
   */
  private support(phys: PhysicsWorld, x: number, z: number): number {
    const c = this.center!, reach = ringRadius() + TACTICS.outerRingStep;
    // (the last slot of a ringer whose centre has moved on may lie outside)
    if (Math.abs(x - c.x) > reach || Math.abs(z - c.z) > reach) return innerSupport(phys, x, z, c.y + 1);
    if (this.nearCount < 0) {
      const { min, max } = RING_BOX, r = reach + R;
      min.x = c.x - r;
      min.y = c.y - 1.01;
      min.z = c.z - r;
      max.x = c.x + r;
      max.y = c.y + 1.01;
      max.z = c.z + r;
      const n = phys.queryInto(RING_BOX, RING_NEAR);
      let k = 0;
      for (let i = 0; i < n; i++) {
        const top = RING_NEAR[i].box.max.y;
        if (top >= min.y && top <= max.y) RING_NEAR[k++] = RING_NEAR[i];
      }
      this.nearCount = k;
    }
    return innerSupportAmong(phys, RING_NEAR, this.nearCount, x, z, c.y + 1);
  }

  private stand(phys: PhysicsWorld, q: Vec3): Vec3 | null {
    const c = this.center!;
    // support under the body's inner half: a slot never overhangs an edge
    const gy = this.support(phys, q.x, q.z);
    if (Math.abs(gy - c.y) > 1) return null;
    const feet = { x: q.x, y: gy, z: q.z };
    if (!phys.isFree(bodyBox({ pos: { ...feet, y: feet.y + 0.02 }, radius: R, height: H - 0.05 }))) return null;
    if (hazardAt(phys, feet, STEER.hazardMargin)) return null;
    return feet;
  }

  /**
   * The slot at `p` if valid, else the nearest valid point on the same bearing toward the centre (a bounded inward march
   * down to 1.2 m from it); null when none validates — never an unvalidated point (S32).
   */
  private feasible(phys: PhysicsWorld | null, p: Vec3, placed: Vec3[]): Vec3 | null {
    const c = this.center!;
    const d = Math.hypot(p.x - c.x, p.z - c.z);
    const inner = Math.min(1, 1.2 / Math.max(d, 1e-6));
    for (let k = 0; k <= 16; k++) {
      const f = 1 - (k / 16) * (1 - inner);
      const q = this.valid(phys, { x: c.x + (p.x - c.x) * f, y: c.y, z: c.z + (p.z - c.z) * f }, placed);
      if (q) return q;
    }
    return null;
  }

  // ------------------------------------------------------------ fairness + turtling
  /** Scheduled landing time of each member's slash (wind-up start + NINJA.slashTelegraph). */
  private readonly slashAt = new Map<number, number>();

  /**
   * KEYED INTERVAL RESERVATIONS (E5): a ranged attacker reserves future landings without fake members. Each key holds
   * one interval [from, to] (sim-time seconds) owned by `ownerId`; it blocks other attackers' slashes landing within
   * TACTICS.slashSpacing of it (from − spacing … to + spacing). Expired entries (to + spacing < now) and those of a
   * member whose alive() is false are dropped lazily by tickIntervals(now) (every ninja calls it each step).
   */
  private readonly intervals = new Map<string, { owner: number; from: number; to: number }>();
  /** Reserve (or replace) the interval under `key`; `now` (optional) also drops expired / dead-owner entries. */
  reserveInterval(key: string, ownerId: number, from: number, to: number, now?: number): void {
    this.pruneIntervals(now);
    this.intervals.set(key, { owner: ownerId, from: Math.min(from, to), to: Math.max(from, to) });
  }
  /**
   * Lazy, self-contained expiry (v4.1 S6): drop the intervals of members whose alive() is false and, given `now`,
   * those that ended (to + slashSpacing < now). Called by canSlash / reserveInterval / intervalCount — no class has
   * to tick the squad.
   */
  private pruneIntervals(now?: number): void {
    for (const [k, v] of this.intervals) {
      const m = this.members.get(v.owner);
      if ((m && !m.alive()) || (now !== undefined && v.to + TACTICS.slashSpacing < now)) this.intervals.delete(k);
    }
  }
  releaseInterval(key: string): void {
    this.intervals.delete(key);
  }
  releaseIntervalsOf(ownerId: number): void {
    for (const [k, v] of this.intervals) if (v.owner === ownerId) this.intervals.delete(k);
  }
  /**
   * Optional helper: drop expired intervals and those of dead members. Every query (canSlash / reserveInterval /
   * intervalCount) prunes dead owners itself; time-based EXPIRY needs a caller that supplies sim time (`now`) — callers
   * that pass no `now` stay compatible but only prune dead owners.
   */
  tickIntervals(now: number): void {
    this.pruneIntervals(now);
  }
  /** Live interval entries (tests: no leaks); `now` (optional) prunes first. */
  intervalCount(now?: number): number {
    this.pruneIntervals(now);
    return this.intervals.size;
  }

  /**
   * May `id` start a slash that lands at `landAt`? Not within TACTICS.slashSpacing of another member's slash, nor of
   * any live interval owned by another attacker.
   */
  canSlash(id: number, landAt: number, now?: number): boolean {
    this.pruneIntervals(now);
    if (this.turn) return true;
    for (const [m, t] of this.slashAt) {
      // a reservation is authoritative until cancelled (cancelSlash: the owner was interrupted or died) or past —
      // whatever the owner's alive() reports meanwhile (a phantom is "absent" during its portal tell)
      if (m === id || !this.members.has(m)) continue;
      if (Math.abs(t - landAt) < TACTICS.slashSpacing) return false;
    }
    for (const v of this.intervals.values()) {
      if (v.owner === id) continue;
      if (landAt > v.from - TACTICS.slashSpacing && landAt < v.to + TACTICS.slashSpacing) return false;
    }
    return true;
  }
  reserveSlash(id: number, landAt: number): void {
    this.slashAt.set(id, landAt);
  }
  cancelSlash(id: number): void {
    this.slashAt.delete(id);
  }

  /** The first (longest-held) living melee attacker: the pincer's partner. */
  leadAttacker(): SquadMember | null {
    for (const m of this.melee) {
      const a = this.members.get(m);
      if (a?.alive()) return a;
    }
    return null;
  }

  private anchor: Vec3 | null = null;
  private anchorSince = 0;
  private lastHurt = -Infinity;
  private trackedAt = -Infinity;
  /** A member saw the player at `pos` (once per step is enough). */
  trackPlayer(pos: Vec3, time: number): void {
    if (this.trackedAt === time) return;
    const gap = time - this.trackedAt > TACTICS.turtleGap; // a long loss of observation restarts the anchor (S29)
    this.trackedAt = time;
    if (gap || !this.anchor || Math.hypot(pos.x - this.anchor.x, pos.z - this.anchor.z) > TACTICS.turtleRadius) {
      this.anchor = { ...pos };
      this.anchorSince = time;
    }
  }
  /** A member was damaged by the player. */
  noteHurt(time: number): void {
    this.lastHurt = time;
  }
  /** The player has dealt no damage and stayed inside TACTICS.turtleRadius for TACTICS.turtleTime. */
  turtling(time: number): boolean {
    return TACTICS.turtle && !!this.anchor && time - this.trackedAt <= TACTICS.turtleGap && time - this.anchorSince >= TACTICS.turtleTime && time - this.lastHurt >= TACTICS.turtleTime;
  }
}

const registry = new WeakMap<PhysicsWorld, Map<number, Squad>>();

/** The squad for `groupId` in the simulation that owns `world` (created on first use). */
export function squadFor(world: PhysicsWorld, groupId: number): Squad {
  let groups = registry.get(world);
  if (!groups) registry.set(world, (groups = new Map()));
  let s = groups.get(groupId);
  if (!s) {
    const sq = (s = new Squad(groupId));
    const battle = battleOf(world.level, groupId);
    if (battle) {
      sq.turn = new SharedTurn(battle.room && !battle.pressing ? { ...battle, pressing: TURN.pressing } : battle);
      if (battle.room) {
        sq.turn.thereFirst(true);
        sq.turn.openBlades(battle.lanes?.blades ?? 1);
      }
      if (battle.yard) {
        sq.turn.nearFirst(true);
        sq.turn.thereFirst(true);
        sq.turn.openBlades(2);
      }
    }
    const g = groups;
    groups.set(groupId, sq);
    sq.onEmpty = () => {
      if (g.get(groupId) === sq) g.delete(groupId);
    };
  }
  return s;
}

/** One group starts over (a battle's reset, enemies/battle.ts): its members have left the simulation and fresh ones follow. */
export function forgetSquad(world: PhysicsWorld, groupId: number): void {
  registry.get(world)?.delete(groupId);
}

/** Every squad of a simulation (debug draw, tests). */
export function squadsOf(world: PhysicsWorld): Squad[] {
  return [...(registry.get(world)?.values() ?? [])];
}

/** The world goes back to the last save point (the game, after a death): every enemy has left the simulation and fresh ones
 *  follow. Forget all squads, so that `squadFor` makes new ones: no ambush counts as sprung, no token is held, no body is
 *  known; and the noises of before, which a fresh red would still hear. */
export function forgetSquads(world: PhysicsWorld): void {
  registry.delete(world);
  forgetNoises(world);
}


/** SQUAD HOLD: what a member of a holdable cell publishes (the blade; other classes adopt it on their branches). */
export interface HoldMember {
  /** May this member be held this step (at rest, nothing pending, its detection meter empty)? */
  holdReady(): boolean;
  /** Grow `box` (null = empty) by everything that could reach this member before the next step's test: its post grown
   *  by its farthest detection (sight, hearing) and anything that springs it (an ambush trigger), plus HOLD.travel. */
  growWakeBox(box: { min: Vec3; max: Vec3 } | null): { min: Vec3; max: Vec3 };
  /** The step's at-rest bookkeeping while held (its clocks and animation time), in place of update(): called by the
   *  member ITSELF from its canSleep when that returns 'hold' (the Sim then skips its update), at most once per step. */
  heldTick(ctx: SimContext): void;
}

/** Benches and tests switch squad holding off to compare (identity (a)); the game leaves it on. */
export const HOLD_SWITCH = { on: true };

export const HOLD = {
  /** m added to every reach: the farthest the player's centre moves in one fixed step (a dash, an air dash, Phase's
   *  blink are all < 0.7 m per step) plus room — a held cell is woken at least one step before anything can notice. */
  travel: 2.5,
  /** m the wake box is RAISED by for the flight test: a player projectile flies at or below its launch ray (flat, then
   *  falling under the shuriken's gravity), and falls at most this far below it within FLIGHT_KEEP — so a lobbed throw
   *  whose ray passes over the box but whose path curves into it still wakes the cell at the throw. */
  flightFall: 0.5 * COMBAT.shurikenGravity * Math.max(0, FLIGHT_KEEP - COMBAT.shurikenFlatTime) ** 2,
} as const;

/** Is `p` inside `b` grown by `g` on every side? */
export function inBox(p: Vec3, b: { min: Vec3; max: Vec3 }, g: number): boolean {
  return p.x >= b.min.x - g && p.x <= b.max.x + g && p.y >= b.min.y - g && p.y <= b.max.y + g && p.z >= b.min.z - g && p.z <= b.max.z + g;
}

/** Can a projectile launched from `p0` with velocity `v`, flying at or below that ray and at most `fall` below it, be inside
 *  `b` within `t` seconds? (the ray against the box with its ROOF raised by `fall`: a slab test) */
export function segmentHitsBox(p0: Vec3, v: Vec3, t: number, b: { min: Vec3; max: Vec3 }, fall: number): boolean {
  let t0 = 0;
  let t1 = t;
  const lo = [b.min.x, b.min.y, b.min.z];
  const hi = [b.max.x, b.max.y + fall, b.max.z];
  const o = [p0.x, p0.y, p0.z];
  const d = [v.x, v.y, v.z];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < lo[i] || o[i] > hi[i]) return false;
      continue;
    }
    let a = (lo[i] - o[i]) / d[i];
    let c = (hi[i] - o[i]) / d[i];
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, c);
    if (t0 > t1) return false;
  }
  return true;
}
