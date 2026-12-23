// The battles of a level (shared/battle.ts), run by the game: one step() per sim step. It keeps each attempt's clock and says which
// group is to start over and which battle is won; taking the members out and spawning them fresh is the game's (then forgetSquad).
import type { Actor, Battle, BattleView, Level, SimContext } from '../../core/contract';
import { boxCenter, type Box3, type Vec3 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { battleOf, companiesOf, edgeBetween, onGround, setBattleAsleep, setBattleWon, setCompanyFallen, setCompanyWaits, setStandsBy, struckStandingBy, type BattleCompany } from '../shared/battle';
import { isBossActor } from '../shared/enemy';
import { inPicture } from '../shared/perception';
import { TURN, type SharedTurn, type TurnLanes } from '../shared/turn';
import { isWisp, WispCoven, type Escort } from '../wisp';
import { squadFor } from './squad';
// (imported by its own path, not through ./index: the wisps import that)

export const BATTLE = {
  /** s outside its ground, added up over one attempt (stepping back in gives none of it back), after which it is as it was. */
  outside: 10,
  /** s after a boss's fight is over before the battles wake. */
  wakeAfter: 3,
  /** s from the blow, or the other's fall, that makes one who stands by join to the first thing he may begin. */
  joinAfter: 0.5,
  /** s a member may be gone without having fallen before the attempt starts over (the game then brings all of them back). */
  missing: 3,
  /** One from outside who fights on its ground keeps it from waking after a boss's fight: `s` at the longest, and only within `dy` m of the player's height. */
  visitor: { s: 60, dy: 4 },
} as const;

/** THE GARDEN (the Mechanics Lead's garden-battle.md, 1, 2 and 7B): a battle in acts, each with its keeper, and waves of reds over the wall. */
export const GARDEN = {
  /** reds in a wave, waves at most, and so reds in all */
  waveSize: 6,
  maxWaves: 4,
  totalWaveReds: 24,
  /** Act 2 opens with so many of wave 1 left, or this many s after act 1 opened. */
  act2AtReds: 2,
  act1FallbackSec: 40,
  /** s from a keeper's fall to the next act. */
  actGapSec: 4,
  /** An act's wave comes as its keeper is down to this share of his health. */
  waveAtHealth: 0.5,
  /** ... or early: fewer reds than this have been on the floor for so many s. */
  earlyWaveFloorReds: 3,
  earlyWaveWaitSec: 6,
  /** At most so many wave reds on the floor at once (4 pressing + 4 in the ring; Lead be64d225). */
  floorRedsCap: 8,
  /** A wave descends this many at a time as places free below floorRedsCap; the rest wait on the wall in plain view. */
  waveStep: 2,
  /** s one of a wave may take to the floor. Until then he counts as living and the next pair waits; after it nobody waits for him any more. */
  arriveSec: 10,
  /** (shared/turn.ts: at most so many press within so many m, the rest hold the ring; s between hits of different enemies) */
  maxPressing: TURN.pressing.max,
  pressWithin: TURN.pressing.within,
  ring: TURN.ring,
  laneSepSec: TURN.laneSepSec,
} as const;
/** What contract.ts is to give `Battle` (the exact diff: ACTS.md). Until then, and after it, this type is both. */
export type BattleGarden = Battle & {
  /** In order; `keeper`: a member's id. The first may have none. */
  acts?: { keeper?: number }[];
  /** The first comes as act 1 opens, the others in their act (waves[k] in acts[k]). `ids`: its reds. */
  waves?: { ids: number[] }[];
  lanes?: TurnLanes;
};
/** A wave comes now: the game (wallWave.ts) brings these in. `wave` counts from 1. */
export interface WaveCall { groupId: number; wave: number; ids: readonly number[] }
/** What a step hands the game. `waves` and `breakOff` (the reds still up as a garden is won: they fight no more, let them leave) are there only when there are any. */
export interface BattleStep { reset: number[]; won: number[]; waves?: WaveCall[]; breakOff?: { groupId: number; ids: number[] }[] }
/** What is wrong with a battle's acts and waves, a plain sentence each (for shared/battle.ts battleProblems); empty: nothing, or it has none. */
export function gardenProblems(b: BattleGarden): string[] {
  if (!b.acts && !b.waves) return [];
  const out: string[] = [], name = `Battle ${b.groupId}`, acts = b.acts ?? [], waves = b.waves ?? [], reds = waves.flatMap((w) => w.ids);
  const keepers = acts.flatMap((a) => (a.keeper === undefined ? [] : [a.keeper]));
  if (!b.ground) out.push(`${name} has acts but no ground.`);
  if (b.companies || b.wisps || b.standBy) out.push(`${name} has acts, so it can have neither companies nor wisps nor anyone who stands by.`);
  if (!acts.length) out.push(`${name} has waves but no acts.`);
  acts.forEach((a, i) => i > 0 && a.keeper === undefined && out.push(`${name}: act ${i + 1} has no keeper; only the first may do without.`));
  if (!keepers.length) out.push(`${name} has no keeper, so it can never be won.`);
  if (waves.length > Math.min(GARDEN.maxWaves, acts.length)) out.push(`${name} has ${waves.length} waves, but at most ${GARDEN.maxWaves}, and one an act.`);
  waves.forEach((w, i) => w.ids.length !== GARDEN.waveSize && out.push(`${name}: wave ${i + 1} is ${w.ids.length} reds, not ${GARDEN.waveSize}.`));
  if (reds.length > GARDEN.totalWaveReds) out.push(`${name} has ${reds.length} reds in its waves, more than ${GARDEN.totalWaveReds}.`);
  if (new Set([...keepers, ...reds]).size !== keepers.length + reds.length) out.push(`${name}: somebody is in two of its waves or acts.`);
  return out;
}

type Member = Actor & { hp?(): number; maxHp?(): number; awareness?(): string; notice?(ctx: SimContext, at: Vec3, reason: 'group'): void; rouse?(ctx: SimContext, at: Vec3): void; callOff?(ctx: SimContext): void };
/** He knows of the player now, also if he lies in wait (rouse: the red; the whites' `notice` springs their group itself). */
const tell = (ctx: SimContext, a: Member, at: Vec3): void => void (a.rouse ? a.rouse(ctx, at) : a.notice?.(ctx, at, 'group'));
/** The acts and waves of one battle in the attempt under way. Its clocks run only while it is fought. */
class Garden {
  readonly keepers: ReadonlySet<number>;
  readonly reds: ReadonlySet<number>;
  /** acts opened, waves called */
  private act = 0;
  private called = 0;
  /** s since the act opened, since the last wave was called, since the act's keeper fell (null: he has not), and with too few reds on the floor */
  private actT = 0;
  private calledT = 0;
  private fellT: number | null = null;
  private fewT = 0;
  /** the reds who have come down on the floor */
  private readonly landed = new Set<number>();
  /** reds of the active wave still waiting on the wall to descend 2 at a time as places free below floorRedsCap */
  private readonly pending: { wave: number; ids: number[] } = { wave: 0, ids: [] };
  /** ids released to descend in the current pair (until they land or arriveSec expires) */
  private readonly descending = new Set<number>();
  /** whose act or wave has not come: they stand by, and no blow makes them join (setCompanyWaits) */
  private readonly waiting = new Set<number>();
  constructor(private readonly groupId: number, private readonly ground: readonly Box3[], private readonly acts: readonly { keeper?: number }[], private readonly waves: readonly { ids: readonly number[] }[]) {
    this.keepers = new Set(acts.flatMap((a) => (a.keeper === undefined ? [] : [a.keeper])));
    this.reds = new Set(waves.flatMap((w) => w.ids));
  }
  reset(): void {
    this.act = this.called = this.actT = this.calledT = this.fewT = 0;
    this.fellT = null;
    this.landed.clear();
    this.pending.wave = 0;
    this.pending.ids.length = 0;
    this.descending.clear();
  }
  /** Is it a fault if this one is not in the game? (A red comes with his wave, and takes his time over the wall.) */
  expects(id: number): boolean {
    return !this.reds.has(id) || this.landed.has(id);
  }
  /** Its last keeper has fallen: whoever is left of the waves does not matter. */
  done(fallen: ReadonlySet<number>): boolean {
    if (!this.keepers.size) return false;
    for (const id of this.keepers) if (!fallen.has(id)) return false;
    return true;
  }
  /** Nobody of it waits any more (it is won, at rest or starts over). */
  dismiss(world: PhysicsWorld, now: number): void {
    if (!this.waiting.size) return;
    const { turn } = squadFor(world, this.groupId);
    for (const id of this.waiting) {
      setCompanyWaits(world, id, false);
      turn?.hold(id, now);
    }
    this.waiting.clear();
  }
  /** Each step of the fight. The wave that comes in it, if one does: never two. */
  step(ctx: SimContext, left: readonly Member[], fallen: ReadonlySet<number>, turn: SharedTurn | null): WaveCall | null {
    const up = new Map(left.map((a) => [a.id, a]));
    this.actT += ctx.dt;
    this.calledT += ctx.dt;
    // who has come down, and is after him from then on (only those released to descend, never those still waiting on the wall)
    for (let k = 0; k < this.called; k++) for (const id of this.waves[k].ids) {
      const a = up.get(id);
      if (!a || !this.descending.has(id) || this.landed.has(id) || !onGround(this.ground, a.pos.x, a.pos.z)) continue;
      this.landed.add(id);
      this.descending.delete(id);
      this.rouse(ctx, a);
    }
    if (this.descending.size > 0 && this.calledT >= GARDEN.arriveSec - 1e-9) {
      this.descending.clear();
      this.pending.ids.length = 0; // (a wave that never came holds nothing up for good)
    }
    const coming = (id: number) => this.descending.has(id) && !this.landed.has(id) && !fallen.has(id);
    const queued = (id: number) => this.pending.ids.includes(id) && !fallen.has(id);
    const living = (k: number) => this.waves[k].ids.filter((id) => up.has(id) || coming(id) || queued(id)).length;
    // THE ACTS
    if (this.act === 0) this.open(ctx, up, turn);
    else {
      const { keeper } = this.acts[this.act - 1], down = keeper === undefined || fallen.has(keeper);
      if (down) this.fellT = this.fellT === null ? 0 : this.fellT + ctx.dt;
      const thinned = this.called > 0 && living(0) <= GARDEN.act2AtReds;
      const over = down && (this.act === 1 ? thinned || this.actT >= GARDEN.act1FallbackSec - 1e-9 : this.fellT! >= GARDEN.actGapSec - 1e-9);
      if (over && this.act < this.acts.length) this.open(ctx, up, turn);
    }
    // whose act or wave has not come yet waits (also after a rest, or put there by the level)
    this.acts.forEach(({ keeper }, i) => i >= this.act && keeper !== undefined && up.has(keeper) && this.wait(ctx, keeper, turn));
    for (let k = this.called; k < this.waves.length; k++) for (const id of this.waves[k].ids) if (up.has(id)) this.wait(ctx, id, turn);
    // THE WAVES, in their order and one at a time; once a wave opens, it descends waveStep (2) at a time as places free below floorRedsCap (8)
    let floor = 0, onWall = false;
    for (let k = 0; k < this.called; k++) {
      for (const id of this.waves[k].ids) {
        const a = up.get(id);
        if (a && this.landed.has(id) && onGround(this.ground, a.pos.x, a.pos.z)) floor++;
        else if (coming(id)) onWall = true;
      }
    }
    if (!onWall) this.descending.clear();
    const busy = onWall || this.pending.ids.length > 0;
    this.fewT = this.called > 0 && !busy && floor < GARDEN.earlyWaveFloorReds ? this.fewT + ctx.dt : 0;
    const n = this.called, wave = this.waves[n];
    if (wave && n < this.act && !busy && (n === 0 || this.halved(n, up, fallen) || this.fewT >= GARDEN.earlyWaveWaitSec - 1e-9)) {
      this.called++;
      this.fewT = 0;
      this.pending.wave = this.called;
      this.pending.ids.push(...wave.ids);
    }
    let call: WaveCall | null = null;
    if (this.pending.ids.length > 0 && !onWall && floor < GARDEN.floorRedsCap) {
      const take = Math.min(GARDEN.waveStep, GARDEN.floorRedsCap - floor, this.pending.ids.length);
      const batch = this.pending.ids.splice(0, take);
      this.calledT = 0;
      for (const id of batch) {
        this.descending.add(id);
        this.join(ctx, id, up.get(id), turn);
      }
      call = { groupId: this.groupId, wave: this.pending.wave, ids: batch };
    }
    const now = this.acts[this.act - 1]?.keeper;
    turn?.stage(now !== undefined && up.has(now) ? now : null, this.reds);
    return call;
  }
  /** WON: whoever is left of the waves breaks off. An open warning is over, he begins nothing more, and the game lets him go. */
  breakOff(ctx: SimContext, left: readonly Member[], turn: SharedTurn | null): number[] {
    const ids: number[] = [];
    for (const a of left) if (this.reds.has(a.id)) {
      a.callOff?.(ctx);
      turn?.hold(a.id, Infinity);
      ids.push(a.id);
    }
    return ids;
  }
  private halved(act: number, up: ReadonlyMap<number, Member>, fallen: ReadonlySet<number>): boolean {
    const { keeper } = this.acts[act];
    if (keeper === undefined) return false;
    const a = up.get(keeper);
    return a ? !!a.hp && !!a.maxHp && a.hp() <= a.maxHp() * GARDEN.waveAtHealth : fallen.has(keeper);
  }
  private open(ctx: SimContext, up: ReadonlyMap<number, Member>, turn: SharedTurn | null): void {
    const act = this.acts[this.act];
    if (!act) return;
    this.act++;
    this.actT = 0;
    this.fellT = null;
    if (act.keeper === undefined) return;
    const a = up.get(act.keeper);
    this.join(ctx, act.keeper, a, turn);
    if (a) this.rouse(ctx, a);
  }
  private wait(ctx: SimContext, id: number, turn: SharedTurn | null): void {
    if (this.waiting.has(id)) return;
    this.waiting.add(id);
    setCompanyWaits(ctx.physics, id, true);
    turn?.hold(id, Infinity);
  }
  private join(ctx: SimContext, id: number, a: Member | undefined, turn: SharedTurn | null): void {
    if (this.waiting.delete(id)) setCompanyWaits(ctx.physics, id, false);
    if (a) turn?.hold(id, ctx.time + BATTLE.joinAfter);
  }
  private rouse(ctx: SimContext, a: Member): void {
    if (ctx.player?.alive() && a.awareness?.() !== 'alert' && !edgeBetween(ctx, a, ctx.player)) tell(ctx, a, { ...ctx.player.pos });
  }
}
/** A company in the attempt under way. `down`: all of its members have fallen in it, and its ground is ordinary ground. */
interface Company { ids: ReadonlySet<number>; ground: BattleCompany['ground']; down: boolean }
interface Run {
  spec: Battle;
  /** its acts and waves; null: it has none */
  garden: Garden | null;
  /** Battle.keeps: it is never put back but by restart() (his death, a load) */
  keeps: boolean;
  /** Battle.companies; null: it has none */
  companies: Company[] | null;
  /** the company on whose ground he stands, or stood last: the only one that begins anything */
  active: Company | null;
  /** members whose company waits (setCompanyWaits) */
  idle: Set<number>;
  /** (keeps) `on`: it has come to rest since it was last fought, and its wisps stay as they are; `fallen`: how many were down then */
  rested: { on: boolean; fallen: number };
  /** who stood by and has joined in this attempt: he does so no more */
  joined: Set<number>;
  ids: ReadonlySet<number>;
  report: BattleView;
  coven: WispCoven | null;
  escorts: (Escort & { pos: Vec3; dead: boolean })[];
  /** he died in this attempt: nobody wins it any more, until restart() */
  lost: boolean;
  /** sim time this attempt began */
  began: number;
  /** who still stands by in it (Battle.standBy) */
  standing: Set<number>;
  /** s one from outside has kept it from waking (BATTLE.visitor) */
  visited: number;
  /** who has really FALLEN in this attempt: SEEN DEAD here, hp 0, by whatever it was: the player's hand or throw, his fire, a kill zone, a
   *  fall out of the world. All of them leave a body, and the sim keeps the dead. Never concluded from a member's not being there. */
  fallen: Set<number>;
  /** Who has STOOD ALIVE in this attempt, the actor himself and not his id (old and fresh may be there together for a step): only he can fall in it. (A dead one still lying there from the attempt before, because the game has not
   *  brought him back yet, is no fallen of this one: Sol, e441bd46. So this runner needs nothing done between two of its steps.) */
  stood: Set<Actor>;
  /** (without a ground, or `keeps`) his health as a NEW attempt, or the end of a rest, found him: nobody is brought back for it, so an old wound is no new blow. Empty in the first attempt: there everybody came whole,
   *  and who is hurt in its very first step has been struck. `again`: this is not the first */
  had: Map<number, number>;
  again: boolean;
  /** s one has been GONE ALIVE: not in the sim, and not seen dead before */
  gone: number;
  /** those of them for whom it has started over already, until they are back; and how many there have ever been. A FAULT of the game wherever
   *  it is not 0: starting over is the net under it, not its cure. */
  away: Set<number>;
  everGone: number;
}

export class Battles {
  private readonly runs: Run[];
  private now = 0;
  private physics: PhysicsWorld | null = null;
  private bossUntil = -Infinity;
  /** BUILT FROM THE LEVEL AS LOADED, BEFORE A SAVE IS APPLIED TO IT (game/runSave.ts applySaveToLevel takes the dead out): the members are counted
   *  here, once. After it, a battle that is won would be missing from the list, its well with it, and one that is not would be won by its
   *  survivors alone. */
  constructor(level: Level) {
    const groups = [...new Set(level.spawns.enemies.map((e) => e.groupId))];
    this.runs = groups.flatMap((groupId) => {
      const spec: BattleGarden | undefined = battleOf(level, groupId);
      if (!spec) return [];
      const garden = spec.acts?.length && spec.ground && !spec.companies?.length ? new Garden(spec.groupId, spec.ground, spec.acts, spec.waves ?? []) : null;
      const ids = level.spawns.enemies.filter((e) => e.groupId === groupId).map((e) => e.id), report: BattleView = { groupId: spec.groupId, state: 'waiting', outside: 0 };
      const ground = spec.ground, keeps = !!spec.keeps && !!ground, rested = { on: false, fallen: 0 };
      const companies = companiesOf(spec)?.map((c): Company => ({ ids: new Set(c.ids), ground: c.ground, down: false })) ?? null;
      const coven = spec.wisps && ground
        ? new WispCoven({
          id: ids[0], // (whose they are: only that there is someone is ever read)
          battleGroup: spec.groupId,
          alive: () => report.state === 'fighting' || rested.on,
          wispQuiet: () => false,
          plannedCuts: () => [],
          wispInCourt: (p) => onGround(ground, p.x, p.z),
          wispSquad: () => (this.physics ? squadFor(this.physics, spec.groupId) : null),
        }, spec.wisps.from, !!spec.opening)
        : null;
      const escorts = ids.map((id) => ({ id, pos: { x: 0, y: 0, z: 0 }, dead: false, isDead(): boolean { return this.dead; } }));
      if (coven) report.wisps = { risen: 0, of: ids.length + 1 };
      return [{ spec, garden, keeps, companies, active: null, idle: new Set<number>(), rested, joined: new Set<number>(), ids: new Set(garden ? [...ids, ...garden.keepers, ...garden.reds] : ids), report, coven, escorts, lost: false, began: -Infinity, standing: new Set<number>(), fallen: new Set<number>(), stood: new Set<Actor>(), had: new Map<number, number>(), again: false, visited: 0, gone: 0, away: new Set<number>(), everGone: 0 }];
    });
  }

  /**
   * The groups to start over (`reset`) and those whose last member has just fallen (`won`). `ctx` is the sim step's own, with its input:
   * who is in his view as a battle opens is read from the screen it publishes (fovY / aspect).
   * A `reset` is NOT a rewind for heals: the game brings the members back and does not call combat's `forgetKills` for them. Within one
   * life of the world each member heals him at most once, however often its battle starts over; only a death or a reload clears that
   * (else he kills one with a finisher, steps out for ten seconds, and does it again).
   */
  step(ctx: SimContext): BattleStep {
    const out: BattleStep = { reset: [], won: [] };
    this.physics = ctx.physics;
    this.now = ctx.time;
    // A BOSS'S FIGHT OUTRANKS A HEART BATTLE: while one is on, every battle not yet won sleeps. One he had begun starts over as it falls
    // asleep, so no half-fought battle waits behind the boss.
    if (ctx.actors.some((a) => isBossActor(a) && (a as Member).hp!() > 0 && a.bossInfo().engaged)) this.bossUntil = ctx.time + BATTLE.wakeAfter;
    const asleep = ctx.time < this.bossUntil - 1e-9;
    for (const run of this.runs) {
      const { spec, report, coven } = run;
      if (report.state === 'won' || asleep === (report.state === 'asleep')) continue;
      // (it does not wake under somebody from outside who fights on its ground: he followed the player there while it slept, and from that step on he would
      // stand beside him blind and not to be hurt, until he goes home. The ronin coder, f7e88f27)
      if (!asleep && spec.ground && run.visited < BATTLE.visitor.s && this.visited(ctx, run)) {
        run.visited += ctx.dt; // (never without end: Sol on 1f1c00bf)
        continue;
      }
      run.visited = 0;
      if (this.over(ctx, run)) continue; // (the last one fell in this very step: it is won below, not put to sleep)
      // (also one not begun yet of which somebody has fallen or is hurt in this step: restart() forgets who has fallen, and nobody would bring
      // him back. The battle would then miss him as one who left alive; the game shell's reader, bb528631)
      const touched = report.state === 'fighting' || ctx.actors.some((a) => run.ids.has(a.id) && ((m: Member) => (m.hp ? m.hp() <= 0 || (!!m.maxHp && m.hp() < m.maxHp()) : !m.alive()))(a as Member));
      if (report.state === 'fighting' && !run.keeps) coven?.end(ctx, true);
      // (ONE WITHOUT A GROUND SLEEPS TOO, the Lead ed9a51b7: else its members would fight on in the middle of a boss's fight. But nobody is brought back for it: its fallen stay
      // down, its wounded stay wounded, and whoever is left loses sight of him and goes home)
      // (so does one that KEEPS its wounds, ground or not: rest())
      if (touched && spec.ground && !run.keeps) out.reset.push(spec.groupId);
      // (an open warning is over in this very step and the turn free, as where the game takes all of them out to put them back. A shuriken in
      // the air still lands, as everywhere: with a ground it goes too, but only because its thrower is taken out, the Lead 4593d117)
      if (asleep && !spec.ground) for (const a of ctx.actors) if (run.ids.has(a.id)) (a as Member).callOff?.(ctx);
      if (run.keeps) this.rest(ctx, run);
      else this.restart(spec.groupId);
      if (asleep) report.state = 'asleep';
      setBattleAsleep(ctx.physics, spec.groupId, asleep);
    }
    for (const run of this.runs) {
      const { spec, ids, report, coven, escorts, garden } = run;
      if (report.state === 'won' || report.state === 'asleep') continue;
      const here = ctx.actors.filter((a): a is Member => ids.has(a.id));
      // (hp, not alive(): a white between two portals is there)
      const left = here.filter((a) => (a.hp ? a.hp() > 0 : a.alive()));
      for (const a of here) if (!left.includes(a) && run.stood.has(a)) {
        run.fallen.add(a.id);
        run.away.delete(a.id);
      }
      for (const a of left) {
        run.stood.add(a);
        run.fallen.delete(a.id); // (brought back: one who lives has not fallen, whatever else lies there under his id)
        run.away.delete(a.id);
      }
      // (WITHOUT A GROUND it is only a turn they share: nobody is ever brought back for it, and whoever is not there, dead in the save or gone, has fallen)
      if (!spec.ground) for (const id of ids) if (!left.some((a) => a.id === id)) run.fallen.add(id);
      // ONE IS GONE WITHOUT HAVING FALLEN (or not in the sim yet): the battle neither begins nor is won for it; it starts over after a while, and
      // the game brings him back with the others. So the well neither opens for nothing nor stays shut for good.
      const missed = (id: number) => !run.fallen.has(id) && !left.some((a) => a.id === id) && (!garden || garden.expects(id));
      if (![...ids].some(missed)) run.gone = 0;
      else {
        const he = ctx.player, near = !!he?.alive() && !!spec.ground && this.on(run, he.pos);
        if ((near || report.state === 'fighting') && !run.lost) run.gone += ctx.dt;
        if (run.gone >= BATTLE.missing - 1e-9) {
          for (const id of ids) if (!run.away.has(id) && missed(id)) {
            run.away.add(id);
            run.everGone++;
          }
          coven?.end(ctx, true);
          this.restart(spec.groupId);
          out.reset.push(spec.groupId);
          continue;
        }
        if (report.state === 'waiting') continue;
      }
      if (report.state === 'waiting') {
        // (after a rest its old dead are no new fall)
        const fell = run.rested.on ? run.fallen.size > run.rested.fallen : spec.ground && !garden ? left.length !== ids.size : here.some((a) => !left.includes(a) && run.stood.has(a));
        if (!spec.ground && run.again) for (const a of left) if (a.hp && !run.had.has(a.id)) run.had.set(a.id, a.hp());
        const struck = fell || left.some((a) => this.hurt(run, a));
        // (one in acts begins as he steps on its floor, seen or not)
        if (!struck && !(garden ? !!ctx.player?.alive() && this.on(run, ctx.player.pos) : this.meets(ctx, run, left))) continue;
        report.state = 'fighting';
        run.rested.on = false;
        coven?.arm(ctx.time);
        // HIS FIRST BLOW BEGINS IT FOR ALL OF THEM, in this very step (the Lead, ccbc86c6): else he takes them from behind one after another, as long as each
        // looks away. They know of him, also of one who threw and has stepped out; nobody warns for a moment. (Without a ground they may stand far apart.)
        if (struck && spec.ground && ctx.player) for (const a of left) {
          squadFor(ctx.physics, spec.groupId).turn?.hold(a.id, ctx.time + BATTLE.joinAfter);
          if (a.awareness?.() !== 'alert') tell(ctx, a, { ...ctx.player.pos });
        }
        this.begin(ctx, run, left);
      }
      if (run.companies) this.stations(ctx, run, run.companies, left);
      for (const e of escorts) e.dead = run.fallen.has(e.id);
      // he has died: it is lost, also when the last one falls with him, until the game's rewind restarts it; its wisps go
      if (!ctx.player?.alive()) run.lost = true;
      if (run.lost) {
        coven?.end(ctx, true);
        continue;
      }
      if (coven) {
        coven.update(ctx, escorts, true);
        report.wisps!.risen = coven.risenNow();
      }
      if (spec.standBy || spec.opening) this.rules(ctx, run, left);
      const done = garden ? garden.done(run.fallen) : run.fallen.size === ids.size;
      if (garden && !done) {
        const call = garden.step(ctx, left, run.fallen, squadFor(ctx.physics, spec.groupId).turn);
        if (call) (out.waves ??= []).push(call);
      }
      if (done && !coven?.pending(escorts)) {
        report.state = 'won';
        setBattleWon(ctx.physics, spec.groupId, true);
        this.dismiss(ctx.physics, run);
        out.won.push(spec.groupId);
        const off = garden?.breakOff(ctx, left, squadFor(ctx.physics, spec.groupId).turn);
        if (off?.length) (out.breakOff ??= []).push({ groupId: spec.groupId, ids: off });
        continue;
      }
      const p = ctx.player;
      // (with companies, the 10 s outside count only on ground of NO company: standing on a fallen company's ground is inside the battle; the Lead c274c8a6)
      if (!spec.ground || !p || !p.alive() || onGround(spec.ground, p.pos.x, p.pos.z)) continue;
      report.outside += ctx.dt;
      if (report.outside < BATTLE.outside - 1e-9) continue;
      if (run.keeps) {
        this.rest(ctx, run);
        continue;
      }
      coven?.end(ctx, true);
      this.restart(spec.groupId);
      out.reset.push(spec.groupId);
    }
    return out;
  }
  /** Is this place on its ground? With companies: on that of one that has not fallen (a fallen one's is ordinary ground); in a battle with wisps, which
   *  roam all of it to the end, on that of any. */
  private on(run: Run, p: Vec3): boolean {
    return run.companies && !run.coven ? run.companies.some((c) => !c.down && onGround(c.ground, p.x, p.z)) : !!run.spec.ground && onGround(run.spec.ground, p.x, p.z);
  }
  /** Does it begin by itself, without a blow: does one of them know of him? One at rest (`keeps`) goes on only when he is back on its ground: whoever still
   *  looks for him as it comes to rest begins nothing. And with nobody left but its wisps his coming is enough. */
  private meets(ctx: SimContext, run: Run, left: readonly Member[]): boolean {
    const knows = left.some((a) => a.awareness?.() === 'alert');
    if (!run.rested.on) return knows;
    return (knows || !left.length) && !!ctx.player?.alive() && this.on(run, ctx.player.pos);
  }
  /** ONE THAT KEEPS ITS WOUNDS COMES TO REST (ten seconds outside, a boss's fight, and again as it wakes): open warnings are over in this very step, and its
   *  clock starts anew. Nothing else is touched: the fallen are still fallen, the wounded wounded, and whoever is up loses sight of him beyond the edge
   *  and goes to his post by his own search's end, as in a battle without a ground (their own standDown() is not for this: the knight's lowers his weapon for good). */
  private rest(ctx: SimContext, run: Run): void {
    this.dismiss(ctx.physics, run);
    for (const a of ctx.actors) {
      const m = a as Member & { groupId?: number };
      if (run.coven && isWisp(a)) {
        // (only a charge still in its warning: one that rises, dashes or cuts goes on)
        if (m.groupId === run.spec.groupId && a.currentSeq() === 'windup') m.callOff?.(ctx);
        continue;
      }
      if (!run.ids.has(a.id)) continue;
      if (m.hp ? m.hp() > 0 : m.alive()) {
        if (m.hp) run.had.set(a.id, m.hp());
        m.callOff?.(ctx);
      } else if (run.stood.has(a)) run.fallen.add(a.id); // (he fell in this very step, or while it slept)
    }
    Object.assign(run.rested, { on: true, fallen: run.fallen.size });
    run.gone = 0;
    Object.assign(run.report, { state: 'waiting', outside: 0 });
  }
  /** COMPANIES, each step of the fight: which have fallen, whose ground he is on, and who therefore waits at his post. On no company's ground nothing
   *  changes: the edge keeps all of them from him. One whose warning or strike is still under way waits from its end on. Whose turn it becomes begins after
   *  the battle's `gap`; an attack of the others still open holds the turn, so it is never before the end of that. */
  private stations(ctx: SimContext, run: Run, companies: readonly Company[], left: readonly Member[]): void {
    const { groupId, gap } = run.spec, p = ctx.player, turn = squadFor(ctx.physics, groupId).turn;
    companies.forEach((c, i) => {
      if (c.down) return;
      for (const id of c.ids) if (!run.fallen.has(id)) return;
      c.down = true;
      setCompanyFallen(ctx.physics, groupId, i, true);
    });
    const here = (c: Company) => !c.down && !!p?.alive() && onGround(c.ground, p.pos.x, p.pos.z);
    if (!run.active || !here(run.active)) run.active = companies.find(here) ?? run.active;
    if (!run.active) return;
    for (const { id } of left) {
      const waits = !run.active.ids.has(id);
      if (waits === run.idle.has(id) || (waits && turn?.holds(id))) continue;
      setCompanyWaits(ctx.physics, id, waits);
      if (waits) run.idle.add(id);
      else run.idle.delete(id);
      turn?.hold(id, waits || run.standing.has(id) ? Infinity : ctx.time + gap);
    }
  }
  /** Is one who is no member, and not at rest, on its ground? */
  private visited(ctx: SimContext, run: Run): boolean {
    return ctx.actors.some((a) => a !== ctx.player && a.faction === 'enemy' && a.alive() && !run.ids.has(a.id) && ((a as Member).awareness?.() ?? 'unaware') !== 'unaware'
      && this.on(run, a.pos) && Math.abs(a.pos.y - (ctx.player ?? a).pos.y) <= BATTLE.visitor.dy);
  }
  /** Is it won with this step: he lives, all of them have fallen in this attempt, and no wisp is here or still to rise for one of them? */
  private over(ctx: SimContext, run: Run): boolean {
    // (also one still waiting: a throw from out of their sight may fell its only member before it has begun. With wisps one is always still to rise then)
    if (run.report.state === 'waiting' ? run.coven : run.report.state !== 'fighting') return false;
    if (run.lost || !ctx.player?.alive()) return false;
    if (run.garden && (run.report.state !== 'fighting' || !run.garden.keepers.size)) return false;
    for (const id of run.garden?.keepers ?? run.ids) {
      const his = ctx.actors.filter((a): a is Member => a.id === id);
      if (his.some((a) => (a.hp ? a.hp() > 0 : a.alive())) || !(run.fallen.has(id) || his.some((a) => run.stood.has(a)))) return false;
    }
    for (const e of run.escorts) e.dead = true;
    return !run.coven?.pending(run.escorts);
  }
  /** Has he been hurt IN THIS ATTEMPT? Asked wherever a wound counts (it begins, who stands by, who is first): without a ground, or where it keeps its wounds, he may bring an old one, which is no blow (Sol on 3b66d04f). */
  private hurt(run: Run, a: Member): boolean {
    return !!a.hp && !!a.maxHp && a.hp() < (run.had.get(a.id) ?? a.maxHp());
  }
  /** An attempt begins: who stands by, and how it opens. One of them already hurt has been attacked: he stands by no more, nor is he first. */
  private begin(ctx: SimContext, run: Run, left: readonly Member[]): void {
    const { standBy, opening } = run.spec;
    run.began = ctx.time;
    if (!standBy && !opening) return;
    const turn = squadFor(ctx.physics, run.spec.groupId).turn;
    const whole = (id: number) => left.some((a) => a.id === id && !this.hurt(run, a));
    for (const { id } of standBy ?? []) {
      const stands = whole(id) && !run.joined.has(id);
      setStandsBy(ctx.physics, id, stands);
      if (stands) run.standing.add(id);
      turn?.hold(id, stands ? Infinity : ctx.time + BATTLE.joinAfter);
    }
    if (!opening) return;
    turn?.open(ctx.time, opening);
    if (opening.first !== undefined && !whole(opening.first)) turn?.passFirst();
  }
  /** Each step of it: who joins now, and, as it opens, whom the player sees. */
  private rules(ctx: SimContext, run: Run, left: readonly Member[]): void {
    const { standBy, opening } = run.spec, turn = squadFor(ctx.physics, run.spec.groupId).turn, lives = (id: number) => left.some((a) => a.id === id);
    const join = (id: number, struck: number | null, at: number): void => {
      run.standing.delete(id);
      run.joined.add(id);
      if (struck === null) setStandsBy(ctx.physics, id, false); // (struck: the mark stays, it turns the rest of that step)
      turn?.hold(id, run.idle.has(id) ? Infinity : at + BATTLE.joinAfter);
      // (he may not have noticed the player yet: whoever joins knows of him)
      const he = left.find((a) => a.id === id);
      if (he && ctx.player && he.awareness?.() !== 'alert' && !edgeBetween(ctx, he, ctx.player)) tell(ctx, he, { ...ctx.player.pos });
    };
    for (const { id, fallen } of standBy ?? []) {
      if (!run.standing.has(id)) continue;
      const struck = struckStandingBy(ctx.physics, id), enough = [...run.fallen].filter((k) => k !== id).length >= fallen;
      if (struck !== null || enough) join(id, struck, struck === null || enough ? ctx.time : struck);
    }
    // (when all who are due have joined and everyone alive still stands by: ONE of them joins, or nobody would fight)
    // (of the company he is on, if it has any: the others wait in any case)
    const up = run.active, those = up ? left.filter((a) => up.ids.has(a.id)) : left;
    if (those.length && those.every((a) => run.standing.has(a.id))) join(standBy!.find((b) => those.some((a) => a.id === b.id))!.id, null, ctx.time);
    const p = ctx.player;
    if (!opening || !turn || !p) return;
    if (opening.first !== undefined && (!lives(opening.first) || run.idle.has(opening.first))) turn.passFirst(); // (nobody waits for one whose company waits)
    if (ctx.time > run.began + opening.alone) return;
    const seen = new Set<number>();
    for (const a of [...left, ...(run.coven?.active() ?? [])]) if (inPicture(ctx, boxCenter(a.bounds()))) seen.add(a.id);
    turn.look(seen);
  }
  /** Nobody of this battle stands by, and no company of it waits. */
  private dismiss(world: PhysicsWorld, run: Run): void {
    for (const { id } of run.spec.standBy ?? []) setStandsBy(world, id, false);
    run.standing.clear();
    run.active = null;
    run.garden?.dismiss(world, this.now);
    if (!run.idle.size) return;
    const turn = squadFor(world, run.spec.groupId).turn;
    for (const id of run.idle) {
      setCompanyWaits(world, id, false);
      turn?.hold(id, this.now); // (from now on held by nothing)
    }
    run.idle.clear();
  }
  /** CharacterView.mourning of this actor (Battle.opening.mourning): 1 until his battle begins, evenly down to 0 over its quiet; undefined:
   *  he is no member of such a battle. */
  mourning(id: number): number | undefined {
    const r = this.runs.find((q) => q.spec.opening?.mourning && q.ids.has(id));
    if (!r) return undefined;
    if (r.report.state === 'waiting' || r.report.state === 'asleep') return 1;
    const quiet = r.spec.opening!.quiet;
    return r.report.state === 'won' || quiet <= 0 ? 0 : Math.max(0, 1 - (this.now - r.began) / quiet);
  }
  /** As before the first attempt (its reset; the game's own after a death), also one that `keeps`: this alone makes it whole again. One with a ground that is won stays won: this does nothing to it.
   *  One without a ground begins anew also then: nothing of it is saved, and its members may stand again after a death. */
  restart(groupId: number): void {
    for (const r of this.runs) if (r.spec.groupId === groupId && (r.report.state !== 'won' || !r.spec.ground)) {
      if (this.physics) setBattleAsleep(this.physics, groupId, false); // (a boss still in his fight puts it to sleep again on the next step)
      r.lost = false;
      r.fallen.clear();
      r.stood.clear();
      r.had.clear();
      r.again = true;
      r.joined.clear();
      r.garden?.reset();
      Object.assign(r.rested, { on: false, fallen: 0 });
      r.companies?.forEach((c, i) => {
        c.down = false;
        if (this.physics) setCompanyFallen(this.physics, groupId, i, false);
      });
      r.gone = 0;
      Object.assign(r.report, { state: 'waiting', outside: 0 });
      if (r.report.wisps) r.report.wisps.risen = 0;
      r.coven?.forget();
      if (this.physics) this.dismiss(this.physics, r);
    }
  }
  /** A saved run: this battle was won before. */
  setWon(world: PhysicsWorld, groupId: number): void {
    setBattleWon(world, groupId, true);
    for (const r of this.runs) if (r.spec.groupId === groupId) {
      Object.assign(r.report, { state: 'won', outside: 0 }, r.report.wisps && { wisps: { risen: r.report.wisps.of, of: r.report.wisps.of } });
      this.dismiss(world, r);
    }
  }
  /** Members gone alive (see Run.gone), per battle. `now` > 0: this battle cannot be fought at the moment. It holds nobody: he may walk off its
   *  ground as ever, and it is asked for again only while he is on it. `ever` > 0: a fault to look into. */
  missing(): { groupId: number; now: number; ever: number }[] {
    return this.runs.map((r) => ({ groupId: r.spec.groupId, now: r.away.size, ever: r.everGone }));
  }
  reports(): readonly Readonly<BattleView>[] {
    return this.runs.map((r) => r.report);
  }
}
