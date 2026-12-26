// THE HUNT's CONTROLLER (the contract's `Hunt`, #449; the Mechanics Lead's accepted design (a)): ONE per Hunt per sim.
// It runs ONCE PER SIM STEP — `step(ctx)` guarded by the step's time — called FIRST by every hunter (from `canSleep`, which
// core's activation asks every non-player actor each step before any update, and from `update`) and by its KEEPER, a
// non-combat runtime actor (id ≥ 10000: no body, an invisible view, never sleeps) so it runs even when every hunter is
// held or absent. The player is the sim's first actor, so it always runs after his update and before any hunter acts.
// Each step, in order: ENDS; FOUND, NOTICES and hit / touch WAKES; at most one CALL; the GLADE rules; SLOTS and SHADOWS.
// It sees its hunters only through `Hunter` (implemented by PhantomActor), so this file imports no actor class.
import type { Actor, CharacterView, HitInfo, HitResult, SimContext } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { NO_HIT } from '../shared/damage';
import { SLEEP_BODY_CLEARANCE, stir } from '../shared/rest';
import { DENSE_FULL_DEPTH, denseDepth } from '../shared/growth';
import { HUNT, HUNT_LULL, HUNT_PAUSE, HUNT_PUNISH, HUNT_QUIET, HUNT_TRUCE, HuntGround, hears, huntsOf, inDisk, inQuiet, membershipFor, paceOfPlayer, type Hunt } from './hunt';
import { BODY_SIZE } from '../../core/contract';
import { ABILITY, COMBAT } from '../shared/tuning';
/** (BLOCKER 2) his projectiles released while ANY hunt's truce sheltered him: one registry per sim (keyed by its bus) */
const SHELTERED_RELEASES = new WeakMap<object, Map<number, number>>();
/** a hunter's telegraph-to-landing time (its appear tell + its leap) and the led cut's lead speed */
/** the phantom's body half-width (a swing reaches its box) */
const HUNT_BODY_R = BODY_SIZE.ninja.radius;

export type HuntRole = 'asleep' | 'striker' | 'shadow';

/** What the controller needs of a hunter (PhantomActor implements it). */
export interface Hunter extends Actor {
  readonly groupId: number;
  /** the hunt it validly belongs to (a member of a VALID hunt group), else null */
  hunterOf(): number | null;
  huntPost(): Vec3;
  huntPostYaw(): number;
  huntRole(): HuntRole;
  /** hp remaining and still in the sim (a phased member counts; `alive()` is not the test) */
  huntLiving(): boolean;
  huntFound(): boolean;
  /** FOUND refreshed for an asleep hunter at his pose (the ordinary ambush discovery and retention distances) */
  huntRefreshFound(p: Actor): void;
  /** woken: alert at him with the cover tell; a striker fights, a shadow phases after its cover tell */
  huntWake(ctx: SimContext, role: 'striker' | 'shadow'): void;
  /** a shadow takes a striker slot: it comes back only through an ordinary marked arrival */
  huntPromote(ctx: SimContext): void;
  /** it FALLS BACK to a shadow — he is inside a glade (`glade` given: its open tell finishes only if its landing is
   *  outside every glade) or a lull began (null): its pending arrival is cancelled, it is demoted at once, and a tell
   *  allowed to finish phases after it resolves */
  huntFallBack(ctx: SimContext, glade: HuntGround | null): void;
  /** the end: every pending attack aborted, home hidden at its post, re-armed at its current health, asleep */
  huntHome(ctx: SimContext): void;
  /** a phased shadow (drawable) */
  huntPhased(): boolean;
  /** where the controller draws it (a drawn shadow) and whom it faces, or null (undrawn) */
  huntDraw(at: Vec3 | null, him: Vec3 | null): void;
  /** FROM OUTSIDE: its authored hunt id whatever it does now (answering or not) */
  huntAuthoredOf(): number | null;
  /** answering him as an ordinary leashed ambusher (its group hurt from outside the bounds) */
  huntAnswering(): boolean;
  /** he damaged it within HUNT.answerWindow before `t` */
  huntHitRecently(t: number): boolean;
  /** he may not target or damage it now (the glade's truce; asleep beyond its answer leash while he is outside) */
  huntSetUntouchable(v: boolean): void;
  /** it starts answering (main's ordinary leashed ambush path); `huntEndAnswer`: he came back inside — a hunter again */
  huntBeginAnswer(ctx: SimContext): void;
  huntEndAnswer(ctx: SimContext): void;
  /** its post (the answer leash is measured from it) */
  huntPost(): Vec3;
  /** where it is now (asleep: its post) */
  huntPosNow(): Vec3;
  /** (HOLD WHILE PUNISHED) standing its recovery or its stand after a cut at `t` */
  huntStandingAt(t: number): boolean;
  /** (R3) its strike on him has not yet resolved (its tell or its leap) */
  huntTelling(): boolean;
  /** in a strike of its own on him, its recovery included */
  huntInStrikeAt(t: number): boolean;
  /** (HUNT_LULL) would it see or hear him now from where it stands, by the ordinary notice rules? It learns nothing by being asked */
  huntNotices(ctx: SimContext, p: Actor): boolean;
  /** how its last marked strike ended: 'cut' (its cut resolved), 'his' (his applied hit ended it), 'other'; null while open */
  huntStrikeEnd(): 'cut' | 'his' | 'other' | null;
  /** (QUIET PLACES) where its body is, or null: it has none in the world (gone) */
  huntStandsAt(): Vec3 | null;
  /** (QUIET PLACES) he is inside one: its open strike is called off if its cut would land in one */
  huntQuietStrike(ctx: SimContext): void;
  /** (QUIET PLACES) it vanishes now, whatever it is doing, and is a shadow; `struck`: his hit from inside sends it away */
  huntLeave(ctx: SimContext, struck: boolean): void;
  /** (QUIET PLACES) it is given back `hp`; a dead one is not */
  huntMend(hp: number): void;
}
export const isHunter = (a: Actor): a is Hunter => typeof (a as Partial<Hunter>).hunterOf === 'function';

/** (tests) what the controller did, step by step. */
export interface HuntStats {
  waves: number;
  lulls: number;
  /** the longest lull so far (s) */
  longestLull: number;
  notices: number;
  calls: number;
  wakes: number;
  promotions: number;
  ends: number;
  steps: number;
}

const CONTROLLERS = new WeakMap<object, Map<number, HuntController | null>>();

/** The controller of hunt `huntId` in this sim (created on first ask), or null when no valid hunt has that id. */
export function huntControllerFor(ctx: SimContext, huntId: number): HuntController | null {
  let m = CONTROLLERS.get(ctx.physics);
  if (!m) CONTROLLERS.set(ctx.physics, (m = new Map()));
  if (m.has(huntId)) return m.get(huntId)!;
  const hunt = huntsOf(ctx.level).find((h) => h.id === huntId) ?? null;
  const groups = membershipFor(ctx.level).groups.get(huntId);
  const c = hunt && groups ? new HuntController(ctx, hunt, groups) : null;
  m.set(huntId, c);
  return c;
}
/** (tests) the controller of a hunt in this sim, if it exists. */
export function existingHuntController(physics: object, huntId: number): HuntController | null {
  return CONTROLLERS.get(physics)?.get(huntId) ?? null;
}

const centreOf = (b: Box3) => ({ x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2, z: (b.min.z + b.max.z) / 2 });
const overlaps = (a: Box3, b: Box3) => a.min.x <= b.max.x && a.max.x >= b.min.x && a.min.y <= b.max.y && a.max.y >= b.min.y && a.min.z <= b.max.z && a.max.z >= b.min.z;
const dXZ = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

export class HuntController {
  readonly ground: HuntGround;
  readonly groups: ReadonlySet<number>;
  /** an encounter is running (from its first successful wake to its end) */
  active = false;
  /** every member dead and the end judged: the keeper leaves the sim */
  done = false;
  keeper: HuntKeeper | null = null;
  readonly stats: HuntStats = { waves: 0, lulls: 0, longestLull: 0, notices: 0, calls: 0, wakes: 0, promotions: 0, ends: 0, steps: 0 };
  /** the hunt-wide clock of telegraph starts: by whom, when */
  private lastTell: { t: number; by: Hunter } | null = null;
  private replied: Hunter | null = null; // the first fighter has used both its cuts; only its partner can open now
  /** HOLD WHILE PUNISHED: each standing striker he is punishing, until when (s) */
  private punish = new Map<Hunter, number>();
  private playerId = -1;
  private readonly standers: Hunter[] = [];
  private readonly byZ: Hunter[] = [];
  /** May `h` START a telegraph at `now`, as far as THE HOLD goes? No while he punishes ANOTHER striker still standing. */
  punishHeld(h: Hunter, now: number): boolean {
    if (!HUNT_PUNISH.on) return false;
    for (const [s, until] of this.punish) {
      if (now >= until - 1e-9 || !s.huntLiving() || !s.huntStandingAt(now)) {
        this.punish.delete(s);
        continue;
      }
      if (s !== h) return true;
    }
    return false;
  }
  private notePunish(s: Hunter, until: number): void {
    this.punish.set(s, Math.max(this.punish.get(s) ?? -Infinity, until));
  }
  private stepAt = NaN;
  private outsideSince: number | null = null;
  private died = false;
  private listening = false;
  /** WAVES AND LULLS: the phase, the starts of this wave, when the lull began and his travel since */
  phase: 'wave' | 'lull' = 'wave';
  waveStarts = 0;
  private lullFrom = 0;
  private lullTravel = 0;
  /** (HUNT_LULL) what this lull's clock has gained or lost by where he stood (s; exactly 0 with both factors 1) */
  private lullGain = 0;
  private noticedAt = -Infinity;
  private litGround: HuntGround | null = null;
  /** (HUNT_PAUSE) the enemies posted in the bounds that are not the hunt's: their posts, by id; how many are alert now; no wave before */
  private readonly posted = new Map<number, Vec3>();
  private others = 0;
  private pauseUntil = -Infinity;
  private lastXZ: { x: number; z: number } | null = null;
  /** QUIET PLACES (HUNT_QUIET), null when the hunt has none: then nothing below is ever written. Is he inside one (this step); no
   *  strike and no promotion before; those his hits from inside sent away; since when each stands inside one; his throws let go inside */
  readonly quiet: NonNullable<Hunt['quiet']> | null;
  private quietIn = false;
  private quietUntil = -Infinity;
  /** … and the health such a hit took: it buys the hunter's flight, no more (mendAway) */
  private readonly away = new Map<Hunter, number>();
  private readonly stoodIn = new Map<Hunter, number>();
  private readonly quietSources = new Map<number, number>();
  /** direct wakes received between steps (a non-assassination hit), judged at the next step */
  private readonly queued = new Set<Hunter>();

  constructor(ctx: SimContext, readonly hunt: Hunt, groups: Set<number>) {
    this.ground = new HuntGround(ctx.level, hunt);
    this.groups = groups;
    this.quiet = hunt.quiet?.length ? hunt.quiet : null;
    for (const e of ctx.level.spawns.enemies) if (e.ambush?.hunt === undefined && this.ground.inside(e.pos.x, e.pos.z)) this.posted.set(e.id, { ...e.pos });
    // (the reviewer's re-check of 74239e10, blocker 2) SHELTER CARRIES ACROSS HUNTS: one registry of his sheltered releases
    // per sim (its event bus), stamped by whichever hunt's truce sheltered him, refused by every hunt's members
    let reg = SHELTERED_RELEASES.get(ctx.events);
    if (!reg) SHELTERED_RELEASES.set(ctx.events, (reg = new Map()));
    this.gladeSources = reg;
    // HOLD WHILE PUNISHED: his swings and throws, judged against the strikers standing their recovery / stand now
    ctx.events.on('swipe', (e) => {
      if (e.ownerId !== this.playerId) return;
      const now = this.eventNow;
      for (const s of this.standers) {
        if (!s.huntLiving() || !s.huntStandingAt(now)) continue;
        const dx = s.pos.x - e.pos.x, dz = s.pos.z - e.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > e.radius + HUNT_BODY_R) continue;
        const off = Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - Math.atan2(e.dir.x, e.dir.z)), Math.cos(Math.atan2(dx, dz) - Math.atan2(e.dir.x, e.dir.z))));
        if (d > HUNT_BODY_R && off > e.arc / 2 + Math.asin(Math.min(1, HUNT_BODY_R / d)) + 1e-9) continue;
        this.notePunish(s, now + HUNT_PUNISH.swingActive + HUNT_PUNISH.grace);
      }
    });
    // BREAKING THE TRUCE (the contract's #474 wording): each APPLIED hit of his on an authored member that damages or kills
    // it breaks it at once, after that hit's `hit` (an assassination is a hit like any: it breaks only if it lands — a
    // refused or failed attempt raises no `hit`); a hit that only WAKES (applied, no damage) breaks it at the controller's
    // next step, after the wake's `ambush` / 'started'
    ctx.events.on('hit', (e) => {
      if (e.attackerId !== this.playerId || !this.memberIds.has(e.targetId)) return;
      // (the hit's own time: a projectile updates after this controller's step, so `eventNow` would be a tick late)
      if (e.damage > 0 || e.killed) this.breakTruce(ctx, this.hitTime ?? this.eventNow, false);
      else this.wakeBreaks.add(e.targetId);
    });
    ctx.events.on('throw', (e) => {
      if (e.ownerId !== this.playerId) return;
      const now = this.eventNow;
      // THE GLADE's TRUCE carries from the RELEASE (the reviewer's read of c654a272 (1b)): a throw made with his centre
      // inside a glade is stamped now; for its whole flight it can target, damage or wake no hunter, wherever he is then
      const pc = this.pRef && this.pRef.alive() ? centreOf(this.pRef.bounds()) : null;
      // (blocker 2) sheltered by ANY hunt of the level whose truce holds — a hunt with no controller yet has an unbroken one
      if (pc && huntsOf(ctx.level).some((hh) => (hh.glades ?? []).some((g) => inDisk(g, pc.x, pc.z)) && !(hh.id === this.hunt.id ? this : existingHuntController(ctx.physics, hh.id))?.truceBroken(now))) {
        this.gladeSources.set(e.projectileId, now); // (the truce rides on the thing thrown: its id, from its release to its end — ONE registry per sim, read by every hunt)
      }
      if (this.quiet && pc && inQuiet(this.quiet, pc.x, pc.z)) this.quietSources.set(e.projectileId, now); // (QUIET PLACES: judged by its release too)
      const sp = Math.hypot(e.vel.x, e.vel.y, e.vel.z) || 1;
      const u = { x: e.vel.x / sp, y: e.vel.y / sp, z: e.vel.z / sp };
      for (const s of this.standers) {
        if (!s.huntLiving() || !s.huntStandingAt(now)) continue;
        const c = { x: s.pos.x - e.pos.x, y: s.pos.y + 1.0 - e.pos.y, z: s.pos.z - e.pos.z };
        const along = c.x * u.x + c.y * u.y + c.z * u.z;
        if (along <= 0) continue;
        const miss = Math.hypot(c.x - u.x * along, c.y - u.y * along, c.z - u.z * along);
        if (miss > HUNT_PUNISH.throwLine + 1e-9) continue;
        this.notePunish(s, now + along / sp); // (in flight to it)
      }
    });
  }
  /** THE TRUCE RIDES ON THE THING THROWN (the Mechanics Lead's ruling on the reviewer's re-check of b8e43637): the ids of
   *  his projectiles released with his centre inside a glade (their `throw` event's `projectileId`) */
  private gladeSources: Map<number, number>;
  /** (for the exact `until`) the sim time of the hit a member is receiving now: set by the member before its `hit` */
  private hitTime: number | null = null;
  noteHitTime(t: number): void {
    this.hitTime = t;
  }
  /** the longest any projectile of his can live (s): a shuriken's life, Ink Fire's range over its speed — an id is pruned
   *  once its projectile can no longer exist (the reviewer's re-check of fb197e4d: 512 ids were kept after all expired) */
  private static readonly SOURCE_LIFE = Math.max(COMBAT.shurikenLife, ABILITY.fire.range / ABILITY.fire.boltSpeed) + 0.5;
  /** (for tests) the inside-release ids still held */
  gladeSourceCount(): number {
    return this.gladeSources.size;
  }
  private pRef: Actor | null = null;
  /** Did this hit come from a thing he released inside a glade? Every projectile hit names its projectile (`sourceId`, the
   *  combat coder's stamp: its direct hit and its burst / splash); a body's own blow names none and is judged by where he
   *  stands (FOUND / touch above). No prediction. */
  gladeThrown(hit: { sourceId?: number }): boolean {
    return typeof hit.sourceId === 'number' && this.gladeSources.has(hit.sourceId);
  }
  /** Is this hit of his judged by its SOURCE (a projectile: where it was released), not by where he stands now? */
  bySource(hit: { sourceId?: number }): boolean {
    return typeof hit.sourceId === 'number';
  }
  /** (QUIET PLACES) was this hit of his made from inside one? A throw by where it was let go (the hit's own `thrownFrom` where it has
   *  one, else the record of its `throw`), a blow of his own by where he stands. */
  quietHit(hit: { sourceId?: number; thrownFrom?: { x: number; z: number } }, p: Actor): boolean {
    if (!this.quiet) return false;
    if (hit.thrownFrom) return inQuiet(this.quiet, hit.thrownFrom.x, hit.thrownFrom.z);
    if (this.bySource(hit)) return this.quietSources.has(hit.sourceId!);
    const c = centreOf(p.bounds());
    return inQuiet(this.quiet, c.x, c.z);
  }
  /** (QUIET PLACES) `h` survived such a hit: from this moment nothing of his finds it; it vanishes on the controller's next step (a
   *  sleeper once that hit has woken it, on the same step). */
  quietStruck(h: Hunter, took: number): void {
    this.away.set(h, took);
  }
  /** (the Mechanics Lead) They are his to hit again, and what that hit took is given back: else out for `back` s, in, one throw, out again
   *  would wear a hunter down from where nothing can answer. A rule for hunters alone (one that goes home keeps the health it has), for the
   *  reason a court's white has at its post: a hit at each return must not add up. What he did to it from outside stays. */
  private mendAway(): void {
    for (const [h, took] of this.away) h.huntMend(took);
    this.away.clear();
  }
  quietAway(h: Hunter): boolean {
    return this.away.has(h);
  }
  /** (QUIET PLACES) is he inside one (this step)? */
  heIsInQuiet(): boolean {
    return this.quietIn;
  }
  /** (QUIET PLACES) no strike opens at `t`: he is inside one, or has not been out for HUNT_QUIET.back yet. */
  private quietHeld(t: number): boolean {
    return t < this.quietUntil - 1e-9;
  }
  /** Count bodies fighting on foot too. A demoted striker can still be in its punish window when a runner ends the lull. */
  private fighting(h: Hunter): boolean {
    return h.huntRole() === 'striker' || (h.huntRole() === 'shadow' && h.huntInStrikeAt(this.clock));
  }
  /** Places for strikers now: the slots, none while a quiet place holds the hunt (the wave and its clocks do not ask this). */
  private room(): number {
    return this.quietHeld(this.clock) ? 0 : this.slots();
  }
  /** (QUIET PLACES) the step's rules, after its wakes and before any promotion. */
  private quietRules(ctx: SimContext, living: readonly Hunter[], quiet: NonNullable<Hunt['quiet']>): void {
    if (this.quietIn)
      for (const h of living) {
        if (h.huntRole() === 'striker') h.huntFallBack(ctx, null); // (its arrival not yet open is called off)
        if (h.huntTelling()) h.huntQuietStrike(ctx); // (one already a shadow too: its warning may still be open)
      }
    for (const h of this.away.keys())
      if (!h.huntLiving()) this.away.delete(h);
      else if (h.huntRole() !== 'asleep') h.huntLeave(ctx, true); // (asleep: the hunt ended as he left its bounds; it is home, and still away)
    if (!this.quietHeld(ctx.time)) this.mendAway(); // (a shadow as any other from now on)
    for (const h of living) {
      const q = h.huntRole() === 'asleep' ? null : h.huntStandsAt();
      if (!q || !inQuiet(quiet, q.x, q.z)) {
        this.stoodIn.delete(h);
        continue;
      }
      const since = this.stoodIn.get(h) ?? ctx.time;
      this.stoodIn.set(h, since);
      if (ctx.time - since >= HUNT_QUIET.leave - 1e-9 && !h.huntTelling()) h.huntLeave(ctx, false);
    }
  }
  /** the sim time of the last step it saw, and that step's dt: his swing / throw handlers run in the NEXT step, before it */
  private clock = 0;
  private lastDt = 0;
  private get eventNow(): number {
    return this.clock + this.lastDt;
  }

  /** A hunter's direct wake (a non-assassination hit): counted at the next step's wakes. */
  queueHit(h: Hunter, byHim = false): void {
    this.queued.add(h);
    if (byHim) this.queuedByHim.add(h);
  }
  /** (R3, the reviewer's read of 6a717ce8 blocker 1) the queued wakes HE caused: only his hits owe him an answer — an
   *  archer's arrow, an enemy's fire, a boss or the world wakes a hunter by the ordinary rules and owes him nothing */
  private readonly queuedByHim = new Set<Hunter>();
  /** May hunter `h` open a telegraph at `t`? Starts by DIFFERENT hunters ≥ startGap apart — measured from the START,
   *  whatever became of its hunter since (killed in its tell, it still counts: the reviewer's read of d83693bd). */
  tellGapOk(h: Hunter, t: number): boolean {
    if (this.quietHeld(t)) return false; // (QUIET PLACES: no strike opens, an owed one neither)
    const answering = !!this.owed && this.owed.by === h && !this.owed.told; // (R3: the owed answer starts despite the lull)
    if (!answering && (this.phase === 'lull' || this.replied === h)) return false;
    // (the reviewer's read of cc05be4b, blocker 2) NO TELL OPENS ON HIM WHILE THE GLADE SHELTERS HIM — checked on the step it
    // would open, for every hunter whatever its role (a demoted shadow's held return opened fresh marks on him there)
    if (this.pRef && this.pRef.alive() && this.sheltered(this.pRef, t)) return false;
    const l = this.lastTell;
    return !l || l.by === h || t - l.t >= HUNT.startGap - 1e-9;
  }
  stampTell(h: Hunter, t: number, counter = false): void {
    this.lastTell = { t, by: h };
    if (!this.active) return;
    // (R3) the owed answer's start: told; it consumes no wave start and leaves the lull as it is
    if (this.owed && this.owed.by === h && !this.owed.told) {
      this.owed.told = true;
      return;
    }
    // An on-foot reply keeps the same two slots and spacing. It never summons a new hunter.
    if (counter) {
      this.replied = h;
      if (!this.standers.some(a => a !== h && a.huntLiving() && a.huntRole() === 'striker')) this.restPair(t);
    } else if (++this.waveStarts >= HUNT.waves.wave) this.restPair(t);
  }
  private restPair(t: number): void {
    if (this.phase === 'lull') return; // never restart the chosen lull
    this.phase = 'lull';
    this.lullFrom = t;
    this.lullTravel = this.lullGain = 0;
    this.stats.lulls++;
  }
  /** A fallen fighter scares off its companion; a wounded one can retreat alone. No replacement this wave. */
  retreat(ctx: SimContext, h: Hunter, fallen: boolean): void {
    if (!this.active) return;
    this.restPair(ctx.time);
    if (!fallen) h.huntLeave(ctx, true);
    else for (const mate of this.standers) {
      if (mate !== h && mate.huntLiving() && (mate.huntRole() === 'striker' || mate.huntInStrikeAt(ctx.time))) mate.huntLeave(ctx, false);
    }
  }
  /** (HUNT_LULL) how fast the lull runs where he stands now: 1 / the factor of that ground. */
  private lullRate(ctx: SimContext, living: readonly Hunter[], p: Actor, c: { x: number; z: number }): number {
    const L = HUNT_LULL;
    if (L.lit !== 1 && this.lit(ctx).onTrail(c.x, c.z)) return 1 / L.lit;
    if (L.dense === 1) return 1;
    if (living.some((h) => h.huntRole() !== 'asleep' && h.huntNotices(ctx, p))) this.noticedAt = ctx.time;
    return ctx.time - this.noticedAt <= L.noticed + 1e-9 && denseDepth(ctx, p.pos) >= DENSE_FULL_DEPTH - 1e-9 ? 1 / L.dense : 1;
  }
  /** The hunt's LIT trails (`main` paths) and the clearings they run through. */
  private lit(ctx: SimContext): HuntGround {
    if (!this.litGround) {
      const main = new Set((ctx.level.paths ?? []).filter((q) => q.main).map((q) => q.id));
      const trails = this.hunt.trails.filter((id) => main.has(id));
      const way = new HuntGround(ctx.level, { ...this.hunt, trails, clearings: [] });
      this.litGround = new HuntGround(ctx.level, { ...this.hunt, trails, clearings: (this.hunt.clearings ?? []).filter((k) => way.onTrail(k.pos.x, k.pos.z)) });
    }
    return this.litGround;
  }
  /** (HUNT_PAUSE) counts the others alert to him; is he fighting them near a post of theirs? */
  private fightsOthers(ctx: SimContext, p: Actor | null): boolean {
    this.others = 0;
    if (!this.posted.size || !p || !HUNT_PAUSE.on) return false;
    let near = false;
    for (const a of ctx.actors) {
      const post = a.kind === 'player' ? undefined : this.posted.get(a.id);
      if (!post || a.hp() <= 0 || a.awareness() !== 'alert') continue; // (living: one that has only vanished for a moment too)
      this.others++;
      near ||= dXZ(p.pos, post) <= HUNT_PAUSE.near + 1e-9;
    }
    return near;
  }
  /** How many may strike at once. */
  private slots(): number {
    return this.others ? Math.max(0, Math.min(HUNT.strikers, HUNT_PAUSE.onHim - this.others)) : HUNT.strikers;
  }
  /** Is he (his bounds' centre) inside the hunt's bounds? */
  isInside(p: Actor): boolean {
    const c = centreOf(p.bounds());
    return this.ground.inside(c.x, c.z);
  }
  /** (FROM OUTSIDE (c); the GLADE's truce) may he not target or damage hunter `h` now? */
  untouchable(h: Hunter, p: Actor, bySource = false): boolean {
    // the glade's truce by WHERE HE STANDS — only for a hit with no source (his own blow); a projectile's hit is judged by
    // where it was released (gladeThrown), never by where he stands when it lands (the reviewer's re-check of fb197e4d)
    if (!bySource && this.sheltered(p, this.clock)) return true;
    return this.outOfReach(h, p, this.isInside(p));
  }
  private outOfReach(h: Hunter, p: Actor, inside: boolean): boolean {
    // (HUNT_PAUSE) the one hit that wakes it stands; from then on, while there is no room for its answer, none lands
    if (this.waits(h) || ((this.others >= HUNT_PAUSE.onHim || this.resting()) && this.queuedByHim.has(h))) return true;
    // (a sleeper struck from outside the bounds would answer at once, as an ordinary ambusher: not in his rest, nor as a sixth)
    if ((this.resting() || this.others >= HUNT_PAUSE.onHim) && h.huntRole() === 'asleep' && !inside) return true;
    if (inside || h.huntAnswering() || h.huntRole() !== 'asleep') return false;
    const q = h.huntPosNow();
    return Math.hypot(p.pos.x - q.x, p.pos.z - q.z) > HUNT.answerRange + 1e-9;
  }
  // FROM OUTSIDE — THE STATED LIMIT (the Lead's e4438ed6): hit-and-run from outside is main's ordinary disengage: three
  // round trips kill a hunter; nothing is ever killed by a player who stays where he threw from.
  // FROM OUTSIDE — THE ROOF (the Lead's 9e819388): from a top no hunter can reach (more than its 2 m reach over arrivable
  // ground) he can hit each sleeping hunter within the answer range exactly once and kill none: it waits phased and
  // untargetable until he comes down (then it answers), or goes home hidden at its current health when he walks beyond its
  // let-go leash — never stranded phased (main's roof-perch class).
  /** (FROM OUTSIDE (a)) he hurt an asleep member of `groupId` from outside: its asleep members answer as main's ordinary
   *  leashed ambush (the hit's own spring follows in its receiveHit); no hunt starts */
  answer(ctx: SimContext, groupId: number): void {
    for (const a of ctx.actors)
      if (isHunter(a) && a.huntAuthoredOf() === this.hunt.id && a.groupId === groupId && a.huntLiving() && !a.huntAnswering() && a.huntRole() === 'asleep') a.huntBeginAnswer(ctx);
  }
  /** (FROM OUTSIDE (d)) he walked back inside while `group` answered: they rejoin the hunt as awake members — strikers while
   *  a slot is free, else shadows (their ordinary demotion) — and the hunt starts by its ordinary rules */
  rejoin(ctx: SimContext, group: readonly Actor[]): void {
    const back = group.filter((a): a is Hunter => isHunter(a) && a.huntAuthoredOf() === this.hunt.id && a.huntAnswering());
    if (!back.length) return;
    for (const h of back) h.huntEndAnswer(ctx);
    const living = ctx.actors.filter((a): a is Hunter => isHunter(a) && a.hunterOf() === this.hunt.id && a.huntLiving());
    let strikers = living.filter((h) => this.fighting(h)).length;
    for (const h of back) {
      h.huntWake(ctx, strikers < this.room() && this.phase === 'wave' ? 'striker' : 'shadow');
      if (h.huntRole() === 'striker') strikers++;
      this.stats.wakes++;
    }
    if (!this.active) {
      this.active = true;
      this.waveStarts = 0;
      this.replied = null;
      if (this.phase === 'wave') this.stats.waves++; // (woken in a pause: shadows, until its first wave opens)
      ctx.events.emit('hunt', { huntId: this.hunt.id, state: 'started', awake: living.filter((h) => h.huntRole() !== 'asleep').length });
    }
  }
  /** BREAKING THE TRUCE: until when the glade gives him no shelter (his last damaging / waking hit + HUNT_TRUCE.breakFor) */
  private truceUntil = -Infinity;
  private truceSignalled = false;
  /** members hit by him with no damage this step: if that hit wakes them, the wake breaks the truce */
  private readonly wakeBreaks = new Set<number>();
  /** the ids of this hunt's members (its authored hunters), for his hits on them */
  private memberIds = new Set<number>();
  /** Is the truce broken at `t` (a hit of his damaged or woke a member within HUNT_TRUCE.breakFor s)? */
  truceBroken(t: number): boolean {
    // (R4) broken until 4 s after his last qualifying hit AND no owed answer is outstanding
    return t < this.truceUntil - 1e-9 || (this.owed !== null && !this.owed.waited) || (this.handOff && !this.handWaited);
  }
  /** (R3) A WAKE IS ANSWERED: a hit of his that woke a member owes him ONE answer — a strike by `by` (the one he woke, else
   *  the nearest awake member) that may start despite the lull and the wave's count; `told` once its telegraph opened;
   *  resolved when that strike has (its cut played out, landed, dodged, missed or cancelled) or nobody awake is left */
  /** `waited`: it had to wait for room (HUNT_PAUSE): from then on it never breaks the glade's truce and is not collected there */
  private owed: { by: Hunter; told: boolean; waited?: boolean } | null = null;
  private handWaited = false;
  /** (HUNT_PAUSE) the owed answer waits: as many as may be on him are on him already */
  private owedWaits = false;
  /** (HUNT_PAUSE.resume) he died; he is back since the last step; until then he is left alone */
  private fell = false;
  private cameBack = false;
  private restUntil = -Infinity;
  private resting(): boolean {
    return this.clock < this.restUntil - 1e-9;
  }
  /** (HUNT_PAUSE) a hunter that may not join them: it waits as a shadow, can neither hurt nor be hurt, and does not follow him out */
  private waits(h: Hunter): boolean {
    return h.huntRole() === 'shadow' && !h.huntInStrikeAt(this.clock) && (this.others >= HUNT_PAUSE.onHim || this.resting() || (this.owedWaits && this.owed?.by === h));
  }
  /** (R3) the members by id (his hits name their target) */
  private readonly byId = new Map<number, Hunter>();
  /** when his NEXT blow is judged (the next step's time): a member's view (`untargetable`) reads it, so the flag says
   *  whether that blow would land */
  now(): number {
    return this.eventNow;
  }
  /** Does the glade shelter him now: inside one, the truce unbroken? */
  sheltered(p: Actor | null, t: number): boolean {
    return this.inGlade(p) && !this.truceBroken(t);
  }
  private breakTruce(ctx: SimContext, t: number, now = true): void {
    this.truceUntil = t + HUNT_TRUCE.breakFor;
    this.truceSignalled = true;
    // ONE 'broken' PER QUALIFYING HIT, each with its new `until` (the contract's #474; the lanterns' timing follows it).
    // From a `hit` listener it is QUEUED and published at this hunt's next step, before its wakes — so every observer of
    // the bus (an `onAny` one too) sees that hit's `hit` first (the reviewer's re-check of 74239e10)
    // (R4) `until`: the truce is not restored before this time (the Lead's e800ec33: no `held` — 'restored' is the only
    // authority on when it is back; an owed answer may keep it broken past `until`)
    const e = { huntId: this.hunt.id, state: 'broken', until: this.truceUntil };
    if (now) ctx.events.emit('huntTruce' as never, e as never);
    else this.pendingBroken.push(e);
  }
  private pendingBroken: { huntId: number; state: string; until: number }[] = [];
  /** the hunt's END and his death clear a broken truce WITHOUT a 'restored' (nothing is saved: a resume starts steady) */
  /** THE DEBT's HAND-OFF (the contract's #474 wording): it passes to the awake living member nearest HIM, judged AFTER this
   *  step's wakes are applied (the reviewer's read of cc05be4b, blocker 3); none awake then → DROPPED. Until then it is in
   *  hand-off: still outstanding (no 'restored' over it). With no living member at all it is dropped at once. */
  private handOff = false;
  private beginHandOff(living: readonly Hunter[]): void {
    this.handWaited = !!this.owed?.waited; // (the same debt, whoever holds it)
    this.owed = null;
    this.handOff = living.some((h) => h.huntLiving());
  }
  private finishHandOff(ctx: SimContext, living: readonly Hunter[], c: Vec3 | null): void {
    if (!this.handOff) return;
    this.handOff = false;
    const next = living.filter((h) => h.huntLiving() && h.huntRole() !== 'asleep').sort((a, b) => (c ? dXZ(a.pos, c) - dXZ(b.pos, c) : 0) || a.id - b.id)[0];
    this.owed = next ? { by: next, told: false, waited: this.handWaited } : null;
    // dropped (nobody awake to answer): the interval closes on this very step if its `until` has passed — after the
    // wakes that decided it, still before any strike (the one case 'restored' follows the step's notices)
    if (!this.owed) this.restoreIfDue(ctx);
  }
  private restoreIfDue(ctx: SimContext): void {
    if (this.truceSignalled && !this.handOff && !this.truceBroken(ctx.time)) {
      this.truceSignalled = false;
      ctx.events.emit('huntTruce' as never, { huntId: this.hunt.id, state: 'restored' } as never);
    }
  }
  private clearTruce(): void {
    this.truceUntil = -Infinity;
    this.truceSignalled = false;
    this.wakeBreaks.clear();
    this.pendingBroken = [];
    this.owed = null;
    this.owedWaits = false;
    this.handOff = false;
  }
  /** Is he (his bounds' centre) inside a glade now? */
  inGlade(p: Actor | null): boolean {
    if (!p) return false;
    const c = centreOf(p.bounds());
    return this.ground.glade(c.x, c.z) !== null;
  }

  // A run of isolated sleepers in Sim order. The proof lasts only for consecutive holds: a missed
  // question, an intervening actor or one full update means somebody could have moved. Never reuse it
  // in another step. A sleeper still checks its own hit, placement, respawn and animation state.
  private nextClear = -1;
  takeClearPost(ctx: SimContext, h: Hunter): boolean {
    if (this.nextClear < 0 || this.stepAt !== ctx.time || ctx.actors[this.nextClear] !== h) return false;
    this.nextClear++;
    return true;
  }
  private allDistant(p: Actor, living: Hunter[]): boolean {
    for (const h of living) {
      if (h.huntRole() !== 'asleep' || h.huntFound() || h.huntTelling() || h.huntPhased()) return false;
      if (dXZ(p.pos, h.pos) <= HUNT.answerRange + 1e-9) return false;
    }
    return true;
  }
  private checkPosts(ctx: SimContext, living: Hunter[]): void {
    const r = SLEEP_BODY_CLEARANCE;
    const first = ctx.actors.indexOf(living[0]);
    // Check the actual positions, not authored spawns: a resume may omit a member or place it off a cap.
    // Keep the previous order. Insertion sort is a single scan while the sleepers stay at their posts.
    const byZ = this.byZ;
    for (let i = 1; i < byZ.length; i++) {
      const h = byZ[i];
      let j = i;
      while (j > 0 && byZ[j - 1].pos.z > h.pos.z) {
        byZ[j] = byZ[j - 1];
        j--;
      }
      byZ[j] = h;
    }
    for (let i = 0; i < living.length; i++) {
      if (ctx.actors[first + i] !== living[i]) return;
      const p = byZ[i].pos;
      for (let j = i - 1; j >= 0 && p.z - byZ[j].pos.z <= r; j--)
        if (Math.abs(p.x - byZ[j].pos.x) <= r) return;
    }
    // All other bodies once, including neutral actors, late spawns and other hunts. Any possible
    // overlap falls back to shared bodyNearby's exact height, radius and rest tests.
    const lo = byZ[0].pos.z - r, hi = byZ[byZ.length - 1].pos.z + r;
    for (let i = 0; i < ctx.actors.length; i++) {
      if (i >= first && i < first + living.length) continue;
      const a = ctx.actors[i], p = a.pos;
      if (p.z < lo || p.z > hi || !a.alive()) continue;
      for (const h of living) if (Math.abs(h.pos.z - p.z) <= r && Math.abs(h.pos.x - p.x) <= r) return;
    }
    this.nextClear = first;
  }

  /** THE STEP (once per sim step; whoever calls first). */
  step(ctx: SimContext, asking?: Hunter): void {
    if (this.stepAt === ctx.time || this.done) return;
    this.stepAt = ctx.time;
    stir(ctx); // (it runs inside the first hunter's canSleep, and may send others home or place them)
    this.nextClear = -1;
    this.stats.steps++;
    // (HOLD WHILE PUNISHED) the clock and the strikers his NEXT swings / throws are judged against: his update runs
    // before this controller's step, so a swing or throw emitted during the next step happens at this time + that dt
    this.clock = ctx.time;
    this.lastDt = ctx.dt;
    for (const [id, t0] of this.gladeSources) if (ctx.time - t0 > HuntController.SOURCE_LIFE) this.gladeSources.delete(id);
    // (stepping out of the ink — a death's respawn, a loaded save, a start — he is not on his feet yet: the rest counts from its end)
    if (this.cameBack || (ctx.player as { spawning?: boolean } | null)?.spawning) {
      this.cameBack = false;
      this.restUntil = ctx.time + ctx.dt + HUNT_PAUSE.resume; // (it is still so on this step: from the next on)
      this.pauseUntil = Math.max(this.pauseUntil, this.restUntil); // (a camp's rest still running: the longer of the two)
    }
    this.playerId = ctx.player?.id ?? -1;
    this.pRef = ctx.player ?? null;
    // (the queued 'broken's of last step's hits, in order: after their `hit`, before this step's END checks and wakes)
    if (this.pendingBroken.length) for (const e of this.pendingBroken.splice(0)) ctx.events.emit('huntTruce' as never, e as never);
    this.hitTime = null;
    if (!this.listening) {
      this.listening = true;
      ctx.events.on('playerDied', () => {
        this.died = this.fell = true;
        this.clearTruce();
      });
      ctx.events.on('playerRespawn' as never, () => {
        this.owed = null; // (the stricter rule (iii): a respawn clears the debt — NOT the truce: a hazard return that is not a
        this.handOff = false; //  death leaves the broken interval running to its `until`, closed by 'restored' as usual)
        if (this.fell) this.cameBack = true; // (after a death: the rest, from the next step on; a hazard return is none)
        this.fell = false;
      });
    }
    if (!this.keeper) {
      this.keeper = new HuntKeeper(ctx.nextId(), this, centreOfPoly(this.hunt.bounds));
      ctx.spawnActor(this.keeper);
    }
    const p = ctx.player && ctx.player.alive() ? ctx.player : null;
    const c = p ? centreOf(p.bounds()) : null;
    if (this.quiet) {
      for (const [id, t0] of this.quietSources) if (ctx.time - t0 > HuntController.SOURCE_LIFE) this.quietSources.delete(id);
      this.quietIn = !!c && inQuiet(this.quiet, c.x, c.z);
      if (this.quietIn) this.quietUntil = ctx.time + ctx.dt + HUNT_QUIET.back; // (it is still so on this step: from the next on)
    }
    // One polygon and truce check for this pose, not one per sleeper. Hits outside this pass still ask at impact.
    const inside = !!c && this.ground.inside(c.x, c.z);
    const glade = !!c && this.ground.glade(c.x, c.z) !== null;
    const sheltered = glade && !this.truceBroken(ctx.time);
    // Answers from outside stay on the authored roster but not in the hunt. Reuse both orders;
    // the id alone is not enough to detect a replacement after a resume.
    const living = this.standers;
    let count = 0, answering = 0, changed = false;
    for (const h of ctx.actors) {
      if (!isHunter(h) || h.huntAuthoredOf() !== this.hunt.id) continue;
      this.memberIds.add(h.id);
      this.byId.set(h.id, h);
      if (!h.huntLiving()) continue;
      h.huntSetUntouchable(!!p && (sheltered || this.outOfReach(h, p, inside)));
      if (h.huntAnswering()) answering++;
      else {
        if (living[count] !== h) changed = true;
        living[count++] = h;
      }
    }
    if (changed || living.length !== count) {
      living.length = this.byZ.length = count;
      for (let i = 0; i < count; i++) this.byZ[i] = living[i];
    }
    if (p && !inside) this.outsideSince ??= ctx.time;
    else this.outsideSince = null;

    // 1. ENDS (an active encounter only): DIED > LEFT > CLEARED
    if (this.active) {
      const reason = this.died || !p ? 'died' : this.outsideSince !== null && ctx.time - this.outsideSince >= HUNT.endOutside - 1e-9 ? 'left' : living.length === 0 && answering === 0 ? 'cleared' : null;
      this.died = false;
      if (reason) {
        // (FROM OUTSIDE (b)) a LEFT end: a hunter he hurt within the answer window answers him instead of going home (not while a quiet
        // place still holds the strikes)
        for (const h of living) if (h.huntRole() !== 'asleep') reason === 'left' && h.huntHitRecently(ctx.time) && !this.waits(h) && !this.quietHeld(ctx.time) ? h.huntBeginAnswer(ctx) : h.huntHome(ctx);
        this.active = false;
        this.lastTell = null;
        this.phase = 'wave';
        this.waveStarts = 0;
        this.replied = null;
        this.queued.clear();
        if (reason !== 'left') this.mendAway(); // (he may stand in a quiet place BEYOND the bounds: those his hits sent away stay out of his reach, at home too)
        this.stoodIn.clear();
        this.stats.ends++;
        ctx.events.emit('hunt', { huntId: this.hunt.id, state: 'ended', reason, awake: 0 });
        this.clearTruce();
        if (reason === 'cleared') this.done = true;
        return;
      }
    }
    this.died = false;
    // (R3) THE OWED ANSWER (settled BEFORE the truce's restore check, so 'restored' comes on the very step it resolves): resolved once its strike has; its answerer replaced if it died before telling (the nearest
    // awake member), dropped if nobody awake is left
    if (this.owed) {
      const o = this.owed;
      // (the Lead's stricter rule) a TOLD answer is discharged ONLY by its cut resolving (hit or miss) or HIS applied hit
      // ending it (or killing the answerer in it); a told strike that ends any other way (a third party's hit, a blocked
      // landing, …) passes the debt to the nearest awake living member, as an untold one does when its holder dies
      if (o.told) {
        if (!o.by.huntLiving() || !o.by.huntTelling()) {
          const end = o.by.huntStrikeEnd();
          if (end === 'cut' || end === 'his') this.owed = null;
          else {
            this.beginHandOff(living);
          }
        }
      } else if (!o.by.huntLiving() || o.by.huntRole() === 'asleep') this.beginHandOff(living);
    }
    // BREAKING THE TRUCE: 'restored' on the first step at or past `until` — after the END checks, before notice and strikes
    this.restoreIfDue(ctx);
    if (!living.length) {
      // nobody left to hunt with (every member dead): the keeper leaves — but never with a 'broken' unclosed (the reviewer's
      // read of cc05be4b, blocker 1): it steps on until its 'restored' (the check above, at its ordinary place in the step)
      if (!answering && !this.truceSignalled) this.done = true;
      return;
    }

    // (THE PAUSE) he fights others here: a lull at once, wherever the wave stood; its ordinary clock runs from the wave's last start (from
    // none: it is over), and it ends no sooner than `rest` s after the pause
    const near = this.fightsOthers(ctx, p);
    if (near) this.pauseUntil = ctx.time + ctx.dt + HUNT_PAUSE.rest; // (it is still so on this step: from the next on)
    if ((near || !this.slots() || ctx.time < this.pauseUntil - 1e-9) && this.phase === 'wave') {
      this.phase = 'lull'; // (or so many are on him from farther off that no hunter may join them; or he left the bounds and is back before `rest` is over)
      this.lullFrom = this.waveStarts > 0 && this.lastTell ? this.lastTell.t : ctx.time - HUNT.waves.lull;
      this.lullTravel = this.lullGain = 0;
      if (this.active) this.stats.lulls++;
    }
    // (WAVES) his XZ travel during a lull; the lull ends on its time or his travel — the next wave fills by marked arrivals
    if (c) {
      // (a jump of more than 1 m in one step — a respawn, a hazard return — is not travel)
      const d = this.lastXZ ? Math.hypot(c.x - this.lastXZ.x, c.z - this.lastXZ.z) : 0;
      const rate = this.phase === 'lull' && p ? this.lullRate(ctx, living, p, c) : 1;
      if (this.phase === 'lull' && d <= 1) this.lullTravel += HUNT_LULL.travel ? d * rate : d;
      if (rate !== 1) this.lullGain += ctx.dt * (rate - 1);
      this.lastXZ ??= { x: 0, z: 0 };
      this.lastXZ.x = c.x;
      this.lastXZ.z = c.z;
    }
    if (this.phase === 'lull' && ctx.time >= this.pauseUntil - 1e-9 && this.slots() > 0 && (ctx.time - this.lullFrom + this.lullGain >= HUNT.waves.lull - 1e-9 || this.lullTravel >= HUNT.waves.lullTravel - 1e-9)) {
      this.stats.longestLull = Math.max(this.stats.longestLull, ctx.time - this.lullFrom);
      this.phase = 'wave';
      this.waveStarts = 0;
      this.replied = null;
      if (this.active) this.stats.waves++; // (a pause before the hunt has begun: its first wave is counted as it begins)
    }

    // Beyond the answer leash of every sleeper (well past FOUND, touch and hearing), the only
    // possible wake is queued. Keep the clocks, other fights, truce and outside flags above live.
    if (!inside && p && !this.active && !answering && !this.queued.size && !this.queuedByHim.size && !this.wakeBreaks.size &&
        !this.owed && !this.handOff && !this.owedWaits && !this.away.size && !this.stoodIn.size && this.allDistant(p, living)) {
      // A keeper that precedes a newly inserted roster cannot vouch for bodies that still have to move.
      if (asking === living[0]) this.checkPosts(ctx, living);
      return;
    }

    // 2. FOUND, then NOTICES and hit / touch WAKES
    const asleep = living.filter((h) => h.huntRole() === 'asleep');
    // (the glade shelters him only while the truce holds: BREAKING THE TRUCE COSTS ITS SHELTER)
    const gladeNow = glade && !this.truceBroken(ctx.time);
    // (THE GLADE's TRUCE, the reviewer's read of c654a272 (1a)) a man in sanctuary finds no hunter and wakes none by touch:
    // FOUND is not refreshed while his centre is inside a glade, and his body touching a hunter there wakes nothing
    if (p && !gladeNow) for (const h of asleep) h.huntRefreshFound(p);
    const wakeGroups = new Set<number>(); // groups woken whole (their found members excepted)
    const wakeOnly = new Set<Hunter>(); // found hunters woken alone (a direct hit or his touch)
    if (p && c && inside && !gladeNow) {
      const pace = paceOfPlayer(p);
      const onT = this.ground.onTrail(c.x, c.z);
      for (const h of asleep)
        if (!h.huntFound() && hears(h.huntPost(), h.huntPostYaw(), c, pace, onT)) {
          wakeGroups.add(h.groupId);
          this.stats.notices++;
          this.noticedAt = ctx.time;
        }
    }
    const direct = (h: Hunter) => (h.huntFound() ? wakeOnly.add(h) : wakeGroups.add(h.groupId));
    const hitWoken = new Set<number>(); // (BREAKING THE TRUCE) members a no-damage hit of his wakes now
    const hitWokenAll: Hunter[] = []; // (R3) every member a hit of his wakes now (each wake owes him an answer)
    // (the reviewer's read of d5f4f1b2, blocker 1) a sleeper his non-silent hit KILLED still wakes its group, as a hit on a
    // white assassin does on main (its group springs before the damage): its woken groupmates owe the answer
    const deadVictimGroups = new Set<number>();
    for (const h of this.queued)
      if (h.huntLiving() && h.huntRole() === 'asleep') {
        direct(h);
        if (this.queuedByHim.has(h)) hitWokenAll.push(h);
        if (this.wakeBreaks.has(h.id)) hitWoken.add(h.id);
      } else if (!h.huntLiving() && h.huntRole() === 'asleep') {
        wakeGroups.add(h.groupId);
        if (this.queuedByHim.has(h)) deadVictimGroups.add(h.groupId);
      }
    this.queued.clear();
    this.queuedByHim.clear();
    this.wakeBreaks.clear();
    if (p && !gladeNow) {
      const pb = p.bounds();
      for (const h of asleep) if (overlaps(pb, h.bounds())) direct(h);
    }
    this.wake(ctx, living, asleep, wakeGroups, wakeOnly);
    this.finishHandOff(ctx, living, c);
    // (R3) A WAKE IS ANSWERED: at most one outstanding; the one he woke answers (the nearest to him if several)
    if (!this.owed && c) {
      const fromDead = asleep.filter((m) => deadVictimGroups.has(m.groupId) && m.huntRole() !== 'asleep');
      const woke = [...hitWokenAll, ...fromDead].filter((h) => h.huntRole() !== 'asleep').sort((a, b) => dXZ(a.pos, c) - dXZ(b.pos, c) || a.id - b.id);
      if (woke.length) this.owed = { by: woke[0], told: false };
    }
    for (const id of hitWoken) if (living.some((h) => h.id === id && h.huntRole() !== 'asleep')) this.breakTruce(ctx, ctx.time); // (after its `ambush` / 'started')

    // 3. THE CALL: at most one per step
    if (this.active && p && c && !gladeNow && this.phase === 'wave') {
      const strikers = living.filter((h) => this.fighting(h)).length;
      const waiting = living.some((h) => h.huntRole() === 'shadow');
      if (living.some((h) => h.huntRole() !== 'asleep') && strikers < this.room() && !waiting) {
        const v = { x: p.vel.x, z: p.vel.z };
        const sp = Math.hypot(v.x, v.z);
        const cands = living.filter((h) => h.huntRole() === 'asleep' && !h.huntFound() && dXZ(h.huntPost(), c) <= HUNT.callRadius + 1e-9);
        const ahead = (h: Hunter) => {
          if (sp < HUNT.stillBelow) return false;
          const q = h.huntPost();
          const dx = q.x - c.x, dz = q.z - c.z;
          const l = Math.hypot(dx, dz);
          return l < 1e-9 || (dx * v.x + dz * v.z) / (l * sp) >= Math.cos((HUNT.callAheadDeg * Math.PI) / 180) - 1e-9;
        };
        cands.sort((a, b) => Number(ahead(b)) - Number(ahead(a)) || dXZ(a.huntPost(), c) - dXZ(b.huntPost(), c) || a.id - b.id);
        if (cands.length) {
          this.stats.calls++;
          this.wake(ctx, living, living.filter((h) => h.huntRole() === 'asleep'), new Set([cands[0].groupId]), new Set());
        }
      }
    }

    const answerer = this.owed ? this.owed.by : null;

    // 4. THE GLADE RULES
    if (gladeNow) for (const h of living) if (h.huntRole() === 'striker' && h !== answerer) h.huntFallBack(ctx, this.ground);
    // (WAVES) a lull: every striker falls back to a shadow — but the one owing him an answer
    if (this.phase === 'lull') for (const h of living) if (h.huntRole() === 'striker' && h !== answerer) h.huntFallBack(ctx, null);
    // (THE PAUSE) others have joined in from farther off: no more strikers than there is room for; an open warning finishes
    if (this.phase === 'wave' && this.others) {
      const on = living.filter((h) => h.huntRole() === 'striker' && h !== answerer).sort((a, b) => Number(a.huntTelling()) - Number(b.huntTelling()) || b.id - a.id);
      const keep = Math.min(this.slots(), HUNT_PAUSE.onHim - this.others - Number(answerer?.huntRole() === 'striker'));
      for (const h of on.slice(0, Math.max(0, on.length - Math.max(0, keep)))) h.huntFallBack(ctx, null);
    }
    if (this.quiet) this.quietRules(ctx, living, this.quiet);
    // (R3) the answerer strikes: a shadow owing it is promoted at once (an ordinary marked arrival), lull or not
    // (HUNT_PAUSE) — but never as one too many on him: it waits for room (that many are alert to him meanwhile: the hunt is never quiet then,
    //  so only its end takes the debt), and while he is in a glade; a warning that has begun runs its course, whoever joins in
    this.owedWaits = false;
    const on = answerer ? living.filter(h => h !== answerer && this.fighting(h)).length : 0;
    // (warned already: it gives up its place as any other does, and its cut comes)
    if (answerer && this.owed!.told && this.others + on >= HUNT_PAUSE.onHim && answerer.huntRole() === 'striker') answerer.huntFallBack(ctx, null);
    if (answerer && !this.owed!.told && p) {
      const inShelter = !!this.owed!.waited && !!c && this.ground.glade(c.x, c.z) !== null;
      // (QUIET PLACES: the same wait, until he has been out of them for HUNT_QUIET.back)
      if (on < this.room() && !this.resting() && !inShelter) {
        if (answerer.huntRole() === 'shadow') answerer.huntPromote(ctx);
      } else if (!answerer.huntTelling()) {
        if (answerer.huntRole() === 'striker') answerer.huntFallBack(ctx, null);
        this.owedWaits = this.owed!.waited = true;
      }
    }

    // 5. SLOTS (shadows promoted by ordinary marked arrivals) and SHADOWS (drawn in the band around him)
    if (p && c && !gladeNow && this.phase === 'wave') {
      let strikers = living.filter((h) => this.fighting(h)).length;
      // (never the one whose owed strike waits: an ordinary place is no way round it)
      const shadows = living.filter((h) => h.huntRole() === 'shadow' && !h.huntInStrikeAt(this.clock) && !(this.owedWaits && this.owed?.by === h)).sort((a, b) => dXZ(a.pos, c) - dXZ(b.pos, c) || a.id - b.id);
      while (strikers < this.room() && shadows.length) {
        shadows.shift()!.huntPromote(ctx);
        this.stats.promotions++;
        strikers++;
      }
    }
    this.drawShadows(ctx, living, c);
  }

  /** Wake the given groups (all their asleep members but the FOUND) and the found hunters woken alone: ONE `ambush` cue
   *  per woken group at the centroid of the woken posts; roles in spawn-id order — a striker while a slot is free (arrivals
   *  not yet materialised count), else a shadow. The encounter starts with its first successful wake. */
  private wake(ctx: SimContext, living: Hunter[], asleep: Hunter[], groups: Set<number>, only: Set<Hunter>): void {
    const byGroup = new Map<number, Hunter[]>();
    for (const h of asleep) {
      if (h.huntRole() !== 'asleep') continue;
      if ((groups.has(h.groupId) && !h.huntFound()) || only.has(h)) byGroup.set(h.groupId, [...(byGroup.get(h.groupId) ?? []), h]);
    }
    if (!byGroup.size) return;
    let strikers = living.filter((h) => this.fighting(h)).length;
    for (const g of [...byGroup.keys()].sort((a, b) => a - b)) {
      const ms = byGroup.get(g)!.sort((a, b) => a.id - b.id);
      const cen = { x: 0, y: 0, z: 0 };
      for (const h of ms) {
        const q = h.huntPost();
        cen.x += q.x / ms.length;
        cen.y += q.y / ms.length;
        cen.z += q.z / ms.length;
      }
      ctx.events.emit('ambush', { groupId: g, pos: cen, duration: HUNT.coverTell });
      for (const h of ms) {
        h.huntWake(ctx, strikers < this.room() && this.phase === 'wave' ? 'striker' : 'shadow');
        if (h.huntRole() === 'striker') strikers++;
        this.stats.wakes++;
      }
    }
    if (!this.active) {
      this.active = true;
      this.waveStarts = 0;
      this.replied = null;
      if (this.phase === 'wave') this.stats.waves++; // (woken in a pause: shadows, until its first wave opens)
      ctx.events.emit('hunt', { huntId: this.hunt.id, state: 'started', awake: living.filter((h) => h.huntRole() !== 'asleep').length });
    }
  }

  /** At most `drawnShadows` phased shadows drawn, paced around him in the band (spread evenly, drifting slowly), each at
   *  least gladeShadowClear beyond every glade's edge, in no quiet place and inside the bounds; the rest undrawn (hidden at their posts). */
  private drawShadows(ctx: SimContext, living: Hunter[], c: Vec3 | null): void {
    // (phased SHADOWS, and STRIKERS phased out for want of a strike: they too pace in the band while they hold)
    const shadows = living.filter((h) => h.huntPhased()).sort((a, b) => Number(b.huntRole() === 'striker') - Number(a.huntRole() === 'striker') || a.id - b.id);
    const [r0, r1] = HUNT.shadowBand;
    const r = (r0 + r1) / 2;
    let drawn = 0;
    shadows.forEach((h, i) => {
      if (!c || drawn >= HUNT.drawnShadows || this.away.has(h)) return h.huntDraw(null, c); // (one sent away from a quiet place: not to be seen)
      let at: Vec3 | null = null;
      for (let k = 0; k < 8 && !at; k++) {
        const a = (i * 2 * Math.PI) / HUNT.drawnShadows + ctx.time * 0.15 + (k * Math.PI) / 4;
        const x = c.x + Math.sin(a) * r, z = c.z + Math.cos(a) * r;
        if (!this.ground.inside(x, z) || !this.ground.clearOfGlades(x, z, HUNT.gladeShadowClear) || (this.quiet && inQuiet(this.quiet, x, z))) continue;
        const g = ctx.physics.groundHeight(x, z, c.y + 3);
        if (Number.isFinite(g.y)) at = { x, y: g.y, z };
      }
      h.huntDraw(at, c);
      if (at) drawn++;
    });
  }
}

function centreOfPoly(poly: readonly { x: number; z: number }[]): Vec3 {
  let x = 0, z = 0;
  for (const q of poly) {
    x += q.x / poly.length;
    z += q.z / poly.length;
  }
  return { x, y: 0, z };
}

/** The hunt's KEEPER: a non-combat runtime actor (id ≥ 10000) that steps its controller every step, so the hunt runs even
 *  when every hunter is held or absent. No body, no contact, never targetable, never alive (no caps count it as an
 *  enemy), an invisible view; it never sleeps (no canSleep). It leaves the sim once its hunt is done. */
export class HuntKeeper implements Actor {
  readonly kind = 'ninja' as const;
  readonly faction = 'enemy' as const;
  readonly vel: Vec3 = { x: 0, y: 0, z: 0 };
  readonly yaw = 0;
  readonly noBodyContact = true;
  constructor(
    readonly id: number,
    readonly controller: HuntController,
    readonly pos: Vec3,
  ) {}
  bounds(): Box3 {
    return { min: { ...this.pos }, max: { ...this.pos } };
  }
  alive(): boolean {
    return false;
  }
  hp(): number {
    return 0;
  }
  maxHp(): number {
    return 1;
  }
  awareness(): 'unaware' {
    return 'unaware';
  }
  gone(): boolean {
    return this.controller.done;
  }
  receiveHit(_hit: HitInfo, _ctx: SimContext): HitResult {
    return NO_HIT;
  }
  update(ctx: SimContext): void {
    this.controller.step(ctx);
  }
  view(): CharacterView {
    return {
      id: this.id,
      kind: 'ninja',
      ninjaClass: 'phantom',
      pos: { ...this.pos },
      vel: { x: 0, y: 0, z: 0 },
      yaw: 0,
      anim: 'idle',
      animTime: 0,
      animProgress: 0,
      comboIndex: 0,
      charge: 0,
      grounded: true,
      wallNormal: null,
      climbDir: null,
      height: 0,
      hp: 0,
      maxHp: 1,
      invulnerable: true,
      hitFlash: 0,
      awareness: 'unaware',
      hidden: true,
      aim: null,
      targetId: null,
      presence: 0,
      untargetable: true,
    };
  }
}
