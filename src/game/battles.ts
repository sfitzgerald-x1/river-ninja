// The game's side of the heart battles (Level.battles). Owned by the captain. The fight itself is run by mechanics/enemies/battle.ts
// (`Battles`), which says what happened; here it is acted on. No Three.js, no DOM.
//   won      saved in that very step, its well open; its members stay dead for the rest of the run, whatever a death takes back
//   not won  after his death, or a reset by the runner, every member is back at his post, whole; none is ever saved as dead
//            (runSave.ts: `HeldBattles`, the one question of a load, a death and a save point)
//   drunk    one heart more and full hearts, once a run, and saved in that step. Like a find it is no part of the save point
// A level without battles: `any` is false and nothing here need be asked, but what a save from another map has won stays in it.
import type { Action, Actor, BattleView, CharacterView, EnemySpawn, GameEvents, HudView, InputState, Level, SimContext, Solid } from '../core/contract';
import { BOSS_NAMES } from '../core/contract';
import type { Box3, Vec3 } from '../core/math';
import type { Sim } from '../core/sim';
import { forgetSquad } from '../mechanics/enemies';
import { Battles, type BattleStep } from '../mechanics/enemies/battle';
import { forgetWhites } from '../mechanics/phantom';
import { isBossActor } from '../mechanics/shared/enemy';
import { bodily, hiding, markOver } from './gateKeepers';
import { replaceGroups } from './resume';
import { heldBattles, wonBattles, type HeldBattles, type RunSave } from './runSave';

/** s he holds `drink` until the well is empty. */
export const DRINK_S = 1;
/** m from his feet to the well: he can drink, and its line shows. */
export const WELL_M = 3;
/** m from where he began to drink: farther off, and it is broken off. */
export const DRINK_STILL_M = 0.3;
/** s from the win until the well's lid is down: nobody drinks before that, and everybody who shows it asks here (BattleView.opening). */
export const LID_S = 1.2;
/** What he may not do while he drinks, by the key or by himself after a tap: each of these breaks it off, in the last step too. */
const DEEDS: readonly Action[] = ['jump', 'dodge', 'attack', 'heavy', 'throw', 'interact', 'ability1', 'ability2', 'ability3'];
/** m within which nobody alive may be alert while he drinks. */
export const DRINK_ALERT_M = 30;
/** m over the well's spot: where the clear line goes to, at a ring's height. */
const LOOK_M = 1;
/** m over that spot at which the well's own body may begin at most. A floor over it begins higher: it is in the way. */
const FOOT_M = 0.3;
/** m under the top of his head: his second line starts there (as in finds.ts). */
const HEAD_DROP = 0.1;

/** At most so many of a shut well's guardians are marked at once. */
export const WELL_MARKS = 4;
/** Those who make up a squad: marked after everybody who leads one or stands alone. */
const RANKS: ReadonlySet<string | undefined> = new Set([undefined, 'blade', 'archer', 'bandit', 'phantom']);

type Line = NonNullable<HudView['keepers']>;
type Body = Pick<Actor, 'pos' | 'alive' | 'bounds'>;
/** WHO STILL KEEPS THE WELL SHUT (the user: "if the user gets up there and approaches it, it should highlight her as a required kill"): of those left, the
 *  leaders first, then the nearest. Whoever lies in ambush isn't given away, unless he is the last one: the number counts him all the same. */
export function marked(left: readonly Actor[], from: Vec3): Actor[] {
  const rank = (a: Actor) => (RANKS.has(a.view().ninjaClass) ? 1 : 0), far = (a: Actor) => Math.hypot(a.pos.x - from.x, a.pos.y - from.y, a.pos.z - from.z);
  return left.filter((a) => bodily(a) && (left.length === 1 || !hiding(a))).sort((a, b) => rank(a) - rank(b) || far(a) - far(b)).slice(0, WELL_MARKS).sort((a, b) => a.id - b.id);
}
type Drinker = Body & Pick<Actor, 'hp' | 'maxHp' | 'view'> & { heal?(pips: number): number };
interface Well {
  groupId: number;
  pos: Vec3;
}

export interface BattleHost {
  sim: Pick<Sim, 'actors' | 'physics' | 'events'>;
  /** Spawn these exactly as at a load. */
  spawn(spawns: EnemySpawn[]): void;
  /** This one stands at his post again (drawn there at once, not sliding there). */
  placed?(id: number): void;
  // A battle in acts (gardenGroups.ts) has more to be told than who won; the others need none of these.
  /** What the runner said in this step, once it has been acted on here. */
  onStep?(out: BattleStep, ctx: SimContext): void;
  /** This battle has started over while he lives: its members are back at their posts, and whoever came later is gone. */
  onReset?(groupId: number): void;
  /** His death takes the world back, and every battle not won starts anew. */
  onRewind?(): void;
}

const dist = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const toBox = (p: Vec3, b: Box3): number => Math.hypot(Math.max(b.min.x - p.x, 0, p.x - b.max.x), Math.max(b.min.y - p.y, 0, p.y - b.max.y), Math.max(b.min.z - p.z, 0, p.z - b.max.z));
const ascending = (ids: Iterable<number>): number[] => [...ids].sort((a, b) => a - b);

/** m from his feet to what a gate's or a seal's line is about (GateKeepers does not say; `gateId` is minus the fort's id for a seal). */
function gateDistance(level: Pick<Level, 'barredGates' | 'forts'>, gateId: number, p: Vec3): number {
  const boxes = gateId < 0 ? level.forts.find((f) => f.id === -gateId)?.seal : level.barredGates?.find((g) => g.id === gateId)?.bar;
  return Math.min(Infinity, ...(boxes ?? []).map((b) => toBox(p, b)));
}

export class HeartBattles {
  /** Has this level any battle? Without one there is nothing to step, draw or drink. */
  readonly any: boolean;
  /** Who of the level belongs to a battle, and which are won: for `standing` and all who ask it. */
  readonly held: HeldBattles;
  /** Also ids this map does not have (a save from another edition): they count, and stay in the save. */
  private readonly won: Set<number>;
  private readonly drunk: Set<number>;
  private readonly runner: Battles | null;
  private readonly wells: readonly Well[];
  private readonly spawns: readonly EnemySpawn[];
  /** Won in this life, the lid still falling: for how many seconds. Never after a load or a death: then it is down. */
  private readonly opening = new Map<number, number>();
  /** The drink under way: where he began it, and for how many seconds he has drunk. */
  private sip: { groupId: number; from: Vec3; t: number } | null = null;
  /** The well whose button he tapped (touch): he drinks from it by himself, until it is empty or anything breaks it off. Then only another tap
   *  begins it again; and from no other well, should one be nearer by now. */
  private tapped: number | null = null;
  /** He has emptied one and not let go since. */
  private sated = false;
  /** He was hurt in this step. */
  private hurt = false;
  /** Battles whose start over has been told for a member still missing: not again before he has been there. */
  private readonly told = new Set<number>();
  /** Battles whose member once left the game without falling: said in the console, once. */
  private readonly faulty = new Set<number>();

  /** BEFORE `applySaveToLevel` (or whatever else takes out the dead): the runner counts a battle's members in the level, and one whose
   *  members are gone would have no well to show. Before the first step too: what the save has won is won from here on. */
  constructor(private readonly level: Level, save: Pick<RunSave, 'battles' | 'wells'> | null, private readonly host: BattleHost) {
    this.any = !!level.battles?.length;
    this.won = wonBattles(save);
    this.drunk = new Set(save?.wells);
    this.held = heldBattles(level, this.won);
    this.wells = (level.battles ?? []).flatMap((b) => (b.well ? [{ groupId: b.groupId, pos: b.well }] : []));
    this.spawns = level.spawns.enemies.filter((e) => this.held.groups.has(e.groupId)).map((e) => ({ ...e, pos: { ...e.pos } }));
    this.runner = this.any ? new Battles(level) : null;
    for (const [groupId, ids] of this.held.groups) {
      if (!this.won.has(groupId)) continue;
      if (!ids.size) console.error(`[battle ${groupId}] built after the save was applied: its well would be gone (HeartBattles comes before applySaveToLevel)`);
      this.runner?.setWon(host.sim.physics, groupId);
    }
    if (this.wells.length) host.sim.events.on('playerDamaged', () => (this.hurt = true));
  }

  // ---------------------------------------------------------------- the fight
  /** A fixed step in which `step` is not called, for he is only appearing: the enemies' ways of a season that comes are prepared (Battles.prepare). Nothing without such a battle. */
  prepare(ctx: SimContext, still = false): void {
    // (`still`: an entrance is shown and the sim's time stands. What the planners spent in its last step would hold the work back for all of it: no step of theirs has this time)
    this.runner?.prepare(still ? { ...ctx, time: -1 } : ctx);
  }
  /** Once per fixed step, right after the sim step, with its own context. True: one was won, and the save is due in this very step. */
  step(ctx: SimContext): boolean {
    if (!this.runner) return false;
    const out = this.runner.step(ctx), { reset, won } = out;
    for (const { groupId, now, ever } of this.runner.missing()) {
      if (!now) this.told.delete(groupId);
      if (!ever || this.faulty.has(groupId)) continue;
      this.faulty.add(groupId);
      console.error(`[battle ${groupId}] a member left the game without falling; the battle starts over`);
    }
    for (const groupId of reset) this.putBack(groupId, ctx);
    for (const [groupId, t] of this.opening) {
      if (t + ctx.dt < LID_S - 1e-9) this.opening.set(groupId, t + ctx.dt);
      else this.opening.delete(groupId);
    }
    let news = false;
    for (const groupId of won) {
      if (!this.held.groups.has(groupId)) continue; // (no ground: nothing to keep, its dead are saved as anybody's)
      news = true;
      this.won.add(groupId);
      const well = this.wells.find((w) => w.groupId === groupId);
      if (!well) continue;
      this.opening.set(groupId, 0);
      this.host.sim.events.emit('wellOpened', { groupId, pos: { ...well.pos } });
    }
    this.host.onStep?.(out, ctx);
    return news;
  }

  /** It starts over while he lives (10 s outside, a boss's fight begun, a member gone from the game): all of it goes, its wisps
   *  too, and every member is back as at a load. Combat is NOT told to forget their kills: in the same life nobody heals him twice. */
  private putBack(groupId: number, ctx: SimContext): void {
    const { sim } = this.host;
    const members = this.spawns.filter((s) => s.groupId === groupId);
    // (whoever came with an act or a wave has a spawn's id and is no spawn of the level: he goes by his group, or he would stay)
    const all = new Set(members.map((s) => s.id));
    for (const a of sim.actors) if (a.faction === 'enemy' && (a as Actor & { groupId?: number }).groupId === groupId) all.add(a.id);
    replaceGroups<SimContext, Actor>(sim, all, new Set([groupId]), [], ctx, {
      release: () => undefined, // (the whole squad is forgotten)
      emitDisengage: () => undefined,
      spawnFresh: () => {
        forgetSquad(sim.physics, groupId);
        forgetWhites(sim.physics, groupId); // (else its old squad would hold the one pursuit for good)
        this.host.spawn(members.map((s) => ({ ...s, pos: { ...s.pos } })));
      },
    });
    for (const s of members) this.host.placed?.(s.id);
    this.host.onReset?.(groupId);
    if (this.told.has(groupId)) return; // (one is still missing: tried again every few seconds, told once)
    if (this.missing(groupId)) this.told.add(groupId);
    sim.events.emit('battleReset', { groupId, posts: members.map((s) => ({ ...s.pos })) });
  }

  /** Is one of its members gone from the game without having fallen? Then it cannot be fought now. */
  private missing(groupId: number): boolean {
    return this.runner!.missing().some((m) => m.groupId === groupId && m.now > 0);
  }

  /** The world goes back after his death (worldReset.ts puts the members back, as `held` says): every battle not won starts anew.
   *  (`restart` does nothing to one that is won.) */
  rewind(): void {
    this.sip = null;
    this.tapped = null;
    this.opening.clear();
    for (const { groupId } of this.level.battles ?? []) this.runner?.restart(groupId);
    this.host.onRewind?.();
  }

  /** A keeper's entrance is shown from now on, and is over (`Battles`): the battle stands still between the two. */
  holdEntrance(ctx: SimContext, groupId: number): void {
    this.runner?.holdEntrance(ctx, groupId);
  }
  releaseEntrance(ctx: SimContext, groupId: number): void {
    this.runner?.releaseEntrance(ctx, groupId);
  }
  /** So many of this battle's acts are won for good (`Battles`): it opens with the one after them, from its next attempt on, or in this one if nothing has opened yet. */
  setClearedActs(groupId: number, count: number): void {
    this.runner?.setClearedActs(groupId, count);
  }

  /** has the alarm gone off in this closed room (`Battle.room`)? From the first loud blow, fall or sighting until it is won or he starts again: the door behind him is barred that long */
  roomAlarm(groupId: number): boolean {
    return this.runner?.roomAlarm(groupId) ?? false;
  }

  // ---------------------------------------------------------------- the well
  /** The nearest well he stands at, not drunk yet, its lid not just falling, with a clear line to it; `open`: only one he may drink from. */
  private wellAt(p: Body, open = false): (Well & { d: number }) | null {
    let best: (Well & { d: number }) | null = null;
    for (const w of this.wells) {
      const d = dist(p.pos, w.pos);
      if (d > WELL_M || (best && d >= best.d) || this.drunk.has(w.groupId) || this.opening.has(w.groupId) || (open && !this.won.has(w.groupId))) continue;
      if (this.clear(p, w.pos)) best = { ...w, d };
    }
    return best;
  }

  /** Is nothing between him and the well but the well: a free line from the middle of his body, or from just under the top of his head?
   *  Its own body is no obstacle, however high: it may be closed from the ground to its roof. */
  private clear(p: Body, { x, y, z }: Vec3): boolean {
    const own = ({ box: { min, max } }: Solid): boolean => min.x <= x && x <= max.x && min.z <= z && z <= max.z && min.y <= y + FOOT_M;
    const { min, max } = p.bounds(), to = { x, y: y + LOOK_M, z };
    return [(min.y + max.y) / 2, max.y - HEAD_DROP].some((from) => !this.host.sim.physics.raycast({ x: p.pos.x, y: from, z: p.pos.z }, to, own));
  }

  /** Is somebody after him: anyone alive and alert near him? (By HP: a white assassin between two places lives.) */
  private hunted(p: Body): boolean {
    return this.host.sim.actors.some((a) => a.faction === 'enemy' && a.hp() > 0 && a.awareness() === 'alert' && dist(a.pos, p.pos) <= DRINK_ALERT_M);
  }

  /** Once per fixed step, after the sim step. `free`: he has his own will (not stepping out of the ink, not fallen). `gain`: the well is
   *  drunk, and what his hearts are now (HeartTracker.grown, or `sync` at the ceiling). True: he has emptied one, and the save is due in this very step.
   *  `moved`: the stick was pushed since the last step, if only for a moment (Input.sample).
   *  `tap`: he has just tapped the button of this well (its groupId) on a touch screen (the user: one tap, no holding). */
  drink(p: Drinker, input: Pick<InputState, 'down' | 'pressed' | 'move'> & { moved?: boolean }, dt: number, free: boolean, gain: () => GameEvents['maxHealthUp'], tap: number | null = null): boolean {
    const hurt = this.hurt;
    this.hurt = false;
    if (!input.down.drink) this.sated = false;
    if (tap !== null && !this.sip) this.tapped = tap;
    const key = input.down.drink && !this.sated, busy = DEEDS.some((a) => input.pressed[a]) || !!input.moved || !!input.move.x || !!input.move.y;
    const still = (key || this.tapped !== null) && free && !hurt && !busy && !(this.sip && dist(this.sip.from, p.pos) > DRINK_STILL_M);
    const well = still && p.alive() ? this.wellAt(p, true) : null;
    if (!well || !(key || this.tapped === well.groupId) || !p.view().grounded || this.hunted(p)) {
      this.sip = null;
      this.tapped = null;
      return false;
    }
    if (this.sip?.groupId !== well.groupId) this.sip = { groupId: well.groupId, from: { ...p.pos }, t: 0 };
    this.sip.t += dt;
    if (this.sip.t < DRINK_S - 1e-9) return false;
    this.sip = null;
    this.tapped = null;
    this.sated = true;
    this.drunk.add(well.groupId);
    const { events } = this.host.sim;
    events.emit('maxHealthUp', gain());
    const healed = Math.floor(p.heal?.(Math.ceil(p.maxHp() - p.hp())) ?? 0);
    if (healed > 0) events.emit('heal', { amount: healed, source: 'well' });
    events.emit('wellDrunk', { groupId: well.groupId, pos: { ...well.pos }, maxHp: p.maxHp() });
    return true;
  }

  // ---------------------------------------------------------------- for this frame
  /** The one line to show: the well's he stands at, or `gate` (GateKeepers.view: a gate's or a seal's) if that is nearer. */
  line(p: Body, gate: Line | null, views: readonly CharacterView[] = []): Line | null {
    const well = p.alive() ? this.wellAt(p) : null;
    if (!well || (gate && gateDistance(this.level, gate.gateId, p.pos) <= well.d)) return gate;
    const { groupId } = well;
    const ids = this.held.groups.get(groupId)!;
    const guards = this.won.has(groupId) ? [] : this.host.sim.actors.filter((a) => ids.has(a.id) && a.hp() > 0), members = guards.length;
    const says = this.says(groupId, members || this.wispsLeft(groupId), p);
    return { gateId: groupId, says, total: ids.size, fallen: ids.size - members, living: says.kind === 'well' ? marked(guards, p.pos).map((a) => markOver(a, views)) : [], open: false };
  }
  /** Its wisps still to fall, those yet to rise included: with all members down they are what keeps the well locked. */
  private wispsLeft(groupId: number): number {
    const w = this.runner!.reports().find((r) => r.groupId === groupId)?.wisps;
    if (!w || this.won.has(groupId)) return 0;
    return w.of - w.risen + this.host.sim.actors.filter((a) => a.id >= 10_000 && (a as Actor & { groupId?: number }).groupId === groupId && a.hp() > 0).length;
  }
  private says(groupId: number, left: number, p: Body): NonNullable<Line['says']> {
    if (this.won.has(groupId) && this.hunted(p)) return { kind: 'wellHunted' };
    if (this.won.has(groupId)) return { kind: 'wellOpen', drinking: this.sip?.groupId === groupId ? Math.min(1, this.sip.t / DRINK_S) : 0 };
    // (asleep for 3 s more after the boss has let him go: nobody to name then)
    const name = this.runner!.reports().find((r) => r.groupId === groupId)?.state === 'asleep' ? this.boss() : null;
    if (name) return { kind: 'wellShut', name };
    return this.missing(groupId) ? { kind: 'wellWaits' } : { kind: 'well', left };
  }
  /** The boss who fights him now, as it reads in a sentence. */
  private boss(): string | null {
    for (const a of this.host.sim.actors) if (isBossActor(a) && a.hp() > 0 && a.bossInfo().engaged) return BOSS_NAMES[a.bossInfo().boss ?? 'shogun'].replace(/^The /, 'the ');
    return null;
  }

  /** "Return to the fight" countdown while outside an active battle's ground (Lead: from the 1st step on a `strip` with `warning: true` while the clock stands still, at once when < 5 s left, else from the 2nd s outside). */
  away(): HudView['battleAway'] {
    const a = this.runner?.away();
    if (!a) return null;
    if (a.warning) return { left: a.left, of: a.of, warning: true };
    return a.left < 5 || a.visit >= 1 ? { left: a.left, of: a.of } : null;
  }

  /** Every battle as it stands, for the renderer: right from the first frame after a load. */
  list(): readonly BattleView[] {
    return (this.runner?.reports() ?? []).map((r): BattleView => {
      const t = this.opening.get(r.groupId);
      if (t !== undefined) return { ...r, opening: t / LID_S };
      return this.drunk.has(r.groupId) ? { ...r, drunk: true } : r;
    });
  }
  /** CharacterView.mourning of this enemy; undefined: he is no mourner. */
  mourning(id: number): number | undefined {
    return this.runner?.mourning(id);
  }

  // ---------------------------------------------------------------- the run
  /** How many wells he has drunk from in this run, each a heart. */
  get hearts(): number {
    return this.drunk.size;
  }
  /** The same for the pause menu's count; null where the level has no well: nobody should look for what is not there yet. */
  get wellsFound(): number | null {
    return this.wells.length ? this.drunk.size : null;
  }
  /** The save's two fields, as they are now. */
  saved(): Pick<RunSave, 'battles' | 'wells'> {
    return { ...(this.won.size ? { battles: ascending(this.won) } : {}), ...(this.drunk.size ? { wells: ascending(this.drunk) } : {}) };
  }
}
