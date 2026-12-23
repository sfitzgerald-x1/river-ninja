// Scripted player bots for the Dragon Empress fairness bench (test-only). REAL player + REAL combat kit, base kit; the
// `berserk` cohort gets the PRODUCTION Berserk (the Bandit King's bell: the only ability a run has at her fight), pressed
// with X (ability1) through the same reaction timer as everything else.
// THE BENCH STANDARD (the honesty audit). perceive() runs every step BEFORE any branch, so no early return can delay or
// skip a roll, and a cue's roll is cleared when the cue ends (also while a higher-priority action was running).
//  (1) TELLS — what he cannot predict: her levitation starting, the pattern she chose (a line / ring drawn, fan bolts in
//      the air), fire lighting under him, a guard's or her own wind-up: ONE roll per occurrence from its first visible
//      frame — decent 0.25 ± 0.04 s + a seeded 0–3 frames, 20 % missed; skilled a seeded 0–3 frames, none missed.
//  (2) WHAT FOLLOWS A RECOGNISED ATTACK — her landing after a descent he saw begin, her broken-cast stun / poise break /
//      flinch (he caused them), the end of her two-cut or a guard's swing: ANTICIPATED at the predictable moment with a
//      timing error — decent a seeded ± 0.08 s, skilled 0–3 frames late — and only if he did not miss that attack's tell.
//      (2b) an anticipated punish never enters a hit area still drawn (her line / ring tells; a ring still closing): he
//      waits outside its edge and goes in once it has resolved — with a drawn area the timing error is lateness only.
//  (3) REACH — he commits to a punish only if his timing + closing at sprint + one swipe's start-up fits the window with
//      ≥ 0.1 s to spare, decided once per opening; otherwise he holds his spacing.
//  (4) No hidden state: his own hits on her levitation are counted from what he saw land, windows from what he saw start.
//   spam    — mashes the sword at the nearest enemy (the Empress first), walks in, never dodges
//   skilled — frame-exact answers: fan → a sideways roll as the bolts arrive, then out of the burning band; line → steps
//             off it during the tell; ring → rolls outward through the thin flame; burning ground → walks out; heavy
//             tells as the heavy bench (cleave: sidestep; sweep / shove / two-cut: roll through; thrust: roll sideways);
//             breaks a levitation with shurikens when it has enough (EMPRESS.levitate.breakShurikens); punishes every landing (combo; a charge spin into a
//             broken cast) — and the heavies' recoveries when she is out of reach
//   decent  — skilled with 0.25 s ± 0.04 reactions and 20 % of the cues missed (every cue, offence included)
import type { Action, Actor, InputState, Level } from '../../core/contract';
import { FIXED_DT, moveDirWorld } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { angleDiff, distXZ, forwardFromYaw, norm3, rightFromYaw, Rng, sub3, type Vec3 } from '../../core/math';
import { isHeavy, type HeavyActor } from '../heavy/heavy';
import type { Player } from '../player';
import { Health } from '../shared/damage';
import { fireField } from '../shared/fire';
import { chestOf, yawToward } from '../shared/targeting';
import { ABILITY, COMBAT, EMPRESS, HEAVY, MOVE } from '../shared/tuning';
import { clearRuns, type HuntDragonView } from '../shared/huntDragon';
import { DRAGON, type EmpressActor, type LineEffect, type RingEffect } from './empress';
import { court, type Court } from './testkit';

const DT = FIXED_DT;

/** Camera-relative input aimed at `target` (camera behind the player; the real kit reads cameraPos / aimDir). */
function aimedAt(from: Actor, target: Vec3, chest: Vec3, down: Action[] = [], pressed: Action[] = [], released: Action[] = []): InputState {
  const yaw = yawToward(from.pos, target);
  const i = scriptedInput(down, pressed, released, yaw);
  const c = chestOf(from);
  const fwd = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  i.cameraPos = { x: c.x - fwd.x * 3, y: c.y + 1, z: c.z - fwd.z * 3 };
  i.aimDir = norm3(sub3(chest, i.cameraPos));
  return i;
}

/** The dragon she has out, as her view publishes it (null: none). */
export const huntDragonOf = (e: EmpressActor): HuntDragonView | null => (e.view() as { huntDragon?: HuntDragonView }).huntDragon ?? null;

/** m he looks ahead for a clear line: about what he runs before he chooses again (0.5 s) and the 3 m he keeps in hand. A longer
 *  look prefers a long line past the dragon to a shorter one away from it, and he meets its head. */
const DRAGON_LOOK = 7;
/** HOW THE BENCH PLAYERS RUN FROM THE HUNTING DRAGON: along the longest clear line away from it (at least 60° from the way to its
 *  head; of equal ones the most directly away), chosen again every 0.5 s or with less than 3 m of it left. A guard's body and
 *  her burning ground end a line as a wall does. */
export class DragonRun {
  private yaw = 0;
  private clear = 0;
  private chosenAt = -Infinity;
  private from: Vec3 = { x: 0, y: 0, z: 0 };
  constructor(private readonly w: Court) {}

  /** The yaw he runs along on this step. */
  next(head: Vec3): number {
    const now = this.w.sim.time;
    const me = this.w.player.pos;
    if (now - this.chosenAt < 0.5 - 1e-9 && this.clear - distXZ(this.from, me) >= 3) return this.yaw;
    const ctx = this.w.ctx();
    const fire = fireField(this.w.sim.physics);
    const guards = this.w.heavies
      .filter((h) => h.alive())
      .map((h) => {
        const b = h.bounds();
        // (his body, its body and a hand's breadth; beside one already, he may still leave it)
        return { pos: h.pos, clear: Math.min((b.max.x - b.min.x) / 2 + 0.7, distXZ(h.pos, me)) };
      });
    let runs = clearRuns(ctx, me, { max: DRAGON_LOOK, inside: (q) => guards.every((g) => distXZ(g.pos, q) >= g.clear - 1e-9) && !fire.burns(ctx, q, 'player') });
    if (Math.max(...runs) === 0) runs = clearRuns(ctx, me, { max: DRAGON_LOOK }); // (in burning ground: out of it, whatever the way)
    const toHead = yawToward(me, head);
    let best = -1;
    let bestOff = 0;
    this.yaw = toHead + Math.PI; // (walled in on every side: straight away)
    this.clear = 0;
    runs.forEach((clear, i) => {
      const yaw = (i / runs.length) * Math.PI * 2;
      const off = Math.abs(angleDiff(toHead, yaw));
      if (off < Math.PI / 3 - 1e-9 || clear <= 0 || clear < best || (clear === best && off <= bestOff)) return;
      best = clear;
      bestOff = off;
      this.yaw = yaw;
      this.clear = clear;
    });
    this.chosenAt = now;
    this.from = { ...me };
    return this.yaw;
  }
}

export type BotKind = 'spam' | 'decent' | 'skilled';

export interface FightResult {
  won: boolean;
  died: boolean;
  /** THE REAL ARENA: seconds her wards stood; seconds he spent within 1 m of a ward box while they stood (cornered at the
   *  ring); seconds he stood OUTSIDE her courtyard (knocked or stepped out); whether he died within 1.5 m of a ward. */
  wardUp: number;
  atWard: number;
  outside: number;
  diedAtWard: boolean;
  t: number;
  pipsLost: number;
  pipsBy: Record<string, number>;
  /** EMPRESS-FAIR R3: her punish windows offered / attempted (the bot ran for it) / those with a sword hit landed; sword hits
   *  in windows; offered within 12 m; pips lost while committed to a window, and in the 2 s after a window hit, by source. */
  /** EMPRESS-FAIR: low-fire crossings attempted / jumped (a held jump at its edge) / ticked during the crossing */
  fireX: { attempted: number; jumped: number; ticked: number };
  safeAsk: { asked: number; found: number };
  /** her longest stretch in her move state while she saw him (started nothing, outside a punish window), s */
  idleMax: number;
  /** her tells: published / delivered / cancelled / still live at the fight's end / settled twice (null: no book) */
  tells: { published: number; delivered: number; cancelled: number; live: number; double: number } | null;
  /** burn ticks by the pattern that lit the patch; seconds he stood in fire with no unburnt spot within 4 m (and with her ring lit) */
  burnBy: Record<string, number>;
  noWayOut: number;
  noWayOutRing: number;
  win: { offered: number; near: number; attempted: number; landed: number; hits: number; pipsIn: Record<string, number>; pipsAfter: Record<string, number>; why: Record<string, number> };
  empressHp: number;
  heaviesKilled: number;
  casts: number;
  castsBy: { fan: number; line: number; ring: number };
  /** THE HUNTING DRAGON: cast, pips he lost to it, how each ended, and how often a living guard's body (within 0.2 m of him)
   *  held him under half the speed he asked for, for longer than 0.3 s, while he ran from one. */
  dragons: number;
  dragonHits: number;
  dragonEnds: Partial<Record<string, number>>;
  guardInWay: number;
  /** Levitations STARTED (each rise; casts = patterns completed, breaks = casts broken). */
  started: number;
  breaks: number;
  shurikensThrown: number;
  shurikenHitsOnHer: number;
  berserks: number;
  deflected: number;
  /** Mean distance her ↔ player while engaged (m), dashes and pillar hops per minute. */
  meanDist: number;
  dashesPerMin: number;
  hopsPerMin: number;
  /** Casts after which the player hit her during her landing recovery. */
  punished: number;
  /** Heavy tells that started while her fire was in the air / about to land (R2: should be 0). */
  heavyTellsInFire: number;
  /** Closest gap between two damaging hits on the player from different attackers (s). */
  closestGap: number;
  /** Guard strikes STARTED (heavy tells) in the fight. */
  guardStrikes: number;
  /** ABILITIES BENCH: Fire casts (bolts released), still Phases (invisibilities started). */
  fires: number;
  phases: number;
  /** EMP-BEAD: beads she gained, beads the player took (each heals REWARD.boss.heal), seconds she was inside a
   *  player-caused break holding a bead (takeable), and seconds inside any player-caused break. NaN without beads. */
  beadsEarned: number;
  beadsTaken: number;
  beadWindow: number;
  breakWindow: number;
  /** Fight times (s) of each bead taken; the source of the hit that killed him ('' when he lived). */
  beadTimes: number[];
  killedBy: string;
  /** Pips the player REGENERATED (health gained not from a heal event: beads, finishers, kills). */
  regenPips: number;
  /** The longest stretch (s) he spent HURT (below full health) without taking damage — regen needs 15 s + 60 s a pip. */
  longestHurtQuiet: number;
}

export interface FightOptions {
  /** EMPRESS-FAIR R3: the bot goes for her PUNISH WINDOW when one of her attacks resolves (default on). The average bot:
   *  reaction as for any opening, only when it can arrive (≤ 12 m at the resolution, nothing of hers lit between), and it
   *  hesitates 30 % of the time (no run); it swings and leaves when her two-cut may answer (half the window). The skilled
   *  bot: every window it can reach (≤ 14.5 m), out before the two-cut. false = the old bot (the window ignored). */
  useWindow?: boolean;
  /** EMPRESS-FAIR low fire: the bot jumps her ground fire when it must cross it (a held jump; the average bot mistimes 1 in
   *  5) and jumps out of a patch lit under it; default on. false = the old bot (it stops at fire's edge). */
  jumpFire?: boolean;
  /** the bot closes and cuts when she has started nothing for 3 s (an idle Empress); default on */
  closeIdle?: boolean;
  /** THE REAL ARENA: a game level (e.g. `buildAscent(seed)` with its spawns cut to her fort's group). Her court, the
   *  player's start (inside its gate) and the rectangle the bot keeps to come from its fort record; the game's gate
   *  controller runs. Absent = the bench court (`empressCourt`). */
  arena?: Level;
  /** METEOR: the bot reads her meteor mark (a cue like her ring's) and leaves the top. Off = today's bot (no reaction). */
  readMeteor?: boolean;
  heavies?: boolean;
  maxTime?: number;
  berserk?: boolean;
  /** With heavies: how many fight (1 removes the second guard from the court; a measurement for the design). */
  heavyCount?: number;
  /** Bot strategy vs the guards: 'hunt' (v1: walk up to the nearest guard and bait it) or 'escort' (default since the
   *  H-ESCORT footwork: leave the holding guards alone, punish a guard only right after its strike, play her). */
  guardPlay?: 'hunt' | 'escort';
  /** MEASUREMENT ONLY: a guard's strike costs 1 pip instead of 2 (the hit's damage is halved on its way into the player). */
  guardPip1?: boolean;
  /** ABILITIES BENCH: Fire (R / ability2) — 'tap': tapped at her NOTICED levitation (a direct hit counts
   *  castBreakWeight toward the break), like the shurikens; 'charged': held from 3 charges and released at level 3 on her
   *  noticed levitation (falls back to a tap with fewer charges). */
  fire?: 'tap' | 'charged';
  /** ABILITIES BENCH: the INVISIBLE-STANDER — a still Phase (F, no stick) whenever its charge is ready and nothing
   *  threatens him; then the ordinary policy (his first attack ends it). */
  phase?: boolean;
  /** ABILITIES BENCH: the BERSERK RUSH — Berserk pressed at once on engage (and whenever ready), and while it lasts he
   *  runs at her and swings, ignoring every threat. Needs `berserk`. */
  rush?: boolean;
  /** The spammer gets only the abilities named here (no Fire / Phase granted on its behalf). */
  kitOnly?: boolean;
  /** MEASUREMENT ONLY (R5): ESCORT guard stats — hp 120 (a fresh Health), poise 45 at the start (the heavy refills to its
   *  own HEAVY.poise after a stagger: the module has no per-spawn override yet). */
  escort?: boolean;
  /** MEASUREMENT ONLY (R5): the second guard is out of the court until she reaches phase 2. */
  secondAtPhase2?: boolean;
  trace?: (line: string) => void;
  /** Called after every sim step (diagnostics). */
  onStep?: (w: Court) => void;
  /** Bench probes: called once before the first step; with every input the bot sends; when a cue is first NOTICED. */
  setup?: (w: Court) => void;
  onInput?: (w: Court, i: InputState, branch: string) => void;
  onNotice?: (cue: string, startedAt: number, noticedAt: number) => void;
}

/** One fight in the POC court. Win = the Empress defeated; loss = the player died (or maxTime). */
export function fight(kind: BotKind, seed: number, o: FightOptions = {}): FightResult {
  const rng = new Rng(0xe3 + seed * 7919);
  // the player's start and the rectangle the bot keeps to: the bench court's, or the REAL arena's fort record
  let start = { x: rng.range(-6, 6), y: 0, z: rng.range(-9, -5) };
  let startYaw = 0;
  let keep = { x0: -15.5, z0: -13.5, x1: 15.5, z1: 13.5 };
  let floorY = 0; // the court floor's height (the bot's ground points: fire reads y)
  if (o.arena) {
    const boss = o.arena.spawns.enemies.find((s) => s.kind === 'shogun')!;
    const fort = o.arena.forts.find((f) => f.bossSpawnId === boss.id)!;
    const c = fort.courtyard;
    keep = { x0: c.min.x + 1.5, z0: c.min.z + 1.5, x1: c.max.x - 1.5, z1: c.max.z - 1.5 };
    floorY = c.min.y + 0.5;
    // inside the gate (its door box), facing into the court: 6–10 m in, ± 3 m across (the bench's start: 6–10 m in
    // from its south wall, ± 6 m about its centre line)
    const g = fort.gate ?? fort.entrances[0];
    const gx = (g.min.x + g.max.x) / 2;
    const gz = (g.min.z + g.max.z) / 2;
    const cx = (c.min.x + c.max.x) / 2;
    const cz = (c.min.z + c.max.z) / 2;
    const alongZ = Math.abs(cz - gz) >= Math.abs(cx - gx);
    const inX = alongZ ? 0 : Math.sign(cx - gx);
    const inZ = alongZ ? Math.sign(cz - gz) : 0;
    const depth = rng.range(6, 10);
    const across = rng.range(-3, 3);
    start = { x: gx + inX * depth + inZ * across, y: g.min.y, z: gz + inZ * depth + inX * across };
    startYaw = Math.atan2(inX, inZ);
  }
  const inKeep = (q: Vec3) => q.x >= keep.x0 && q.x <= keep.x1 && q.z >= keep.z0 && q.z <= keep.z1;
  const w: Court = court({ heavies: o.heavies ?? true, playerAt: start, playerYaw: startYaw, level: o.arena, gates: (o as { swing?: boolean }).swing ? 'swing' : !!o.arena });
  const p = w.real as Player;
  const E: EmpressActor = w.empress;
  const fire = fireField(w.sim.physics);
  if ((o.heavies ?? true) && o.heavyCount === 1) {
    const extra = w.heavies[1];
    w.sim.actors = w.sim.actors.filter((a) => a !== extra);
    w.heavies.splice(1, 1);
    w.enemies.splice(w.enemies.indexOf(extra), 1);
  }
  if (o.escort)
    for (const h of w.heavies) {
      (h as unknown as { health: Health }).health = new Health(120);
      (h as unknown as { poise: number }).poise = 45;
    }
  let reserve: (typeof w.heavies)[number] | null = null;
  if ((o.heavies ?? true) && o.secondAtPhase2 && w.heavies.length > 1) {
    reserve = w.heavies[1];
    w.sim.actors = w.sim.actors.filter((a) => a !== reserve);
  }
  w.run(0.05);
  w.engage();
  /** Her hunting dragon as he sees it before this step (always null with DRAGON.on false), and his run from it. */
  let dragonNow: HuntDragonView | null = null;
  let dragonRun: DragonRun | null = null;
  let dragonHits = 0;
  const LEAD = Math.ceil(MOVE.dodgeIFrameStart / DT) + 1;
  // ---- the PRODUCTION Berserk (X / ability1): invincible ABILITY.berserk.duration, the cooldown from the press
  let berserks = 0;
  let deflected = 0;
  const berserkView = () => ((p.hud() as { abilities?: { id: string; unlocked: boolean; cooldown: number; active?: number }[] }).abilities ?? []).find((a) => a.id === 'berserk');
  if (o.berserk) {
    w.kit.combat.grantAbility!('berserk');
    w.sim.events.on('abilityUsed', (e) => {
      if (e.ownerId === p.id && e.id === 'berserk') berserks++;
    });
    const pl = p as unknown as { receiveHit(h: { damage: number }, c: unknown): { applied: boolean } };
    const orig = pl.receiveHit.bind(pl);
    pl.receiveHit = (h, c) => {
      const r = orig(h, c);
      if (!r.applied && h.damage > 0 && (berserkView()?.active ?? 0) > 0) deflected++;
      return r;
    };
  }
  // ---- ABILITIES BENCH: Fire and Phase (production kit), and the bead meters
  let fires = 0;
  let phases = 0;
  const abView = (id: string) => ((p.hud() as { abilities?: { id: string; unlocked: boolean; cooldown: number; charges?: number; active?: number }[] }).abilities ?? []).find((a) => a.id === id);
  if (o.fire) w.kit.combat.grantAbility!('fire' as never);
  if (o.phase || (kind === 'spam' && !o.kitOnly)) w.kit.combat.grantAbility!('phase' as never);
  if (kind === 'spam' && !o.fire && !o.kitOnly) w.kit.combat.grantAbility!('fire' as never);
  w.sim.events.on('abilityUsed', (e) => {
    if (e.ownerId !== p.id) return;
    if (e.id === 'fire') fires++;
    if (e.id === 'phase' && !('to' in (e as object))) phases++; // the still Phase (a directional step carries `to`)
  });
  const Eb = E as unknown as { takeInkBead?: () => boolean; inkBeads?: () => number; inPlayerBreak?: () => boolean; beadAccess?: () => boolean };
  let beadsTaken = 0;
  const beadTimes: number[] = [];
  let beadsEarned = 0;
  let beadWindow = 0;
  let breakWindow = 0;
  let lastBeads = 0;
  const hasBeads = typeof Eb.takeInkBead === 'function';
  if (hasBeads) {
    const orig = Eb.takeInkBead!.bind(E);
    Eb.takeInkBead = () => {
      const r = orig();
      if (r) {
        beadsTaken++;
        beadTimes.push(w.sim.time);
      }
      return r;
    };
  }
  let fireHold = false;
  let lastFirePress = -99;
  let lastFireLaunch = -99;
  w.sim.events.on('throw', (e) => {
    if (e.ownerId === p.id && e.kind === 'fireBolt') lastFireLaunch = w.sim.time;
  });
  // ---- what the bot perceives: tells (with reaction delay / misses for the decent bot)
  type Tell = { t: number; kind: string; dur: number; enemy: number; miss: boolean; react: number };
  const tells: Tell[] = [];
  const slow = kind === 'decent';
  w.sim.events.on('enemyTelegraph', (e) => o.trace?.(`  TELL ${w.sim.time.toFixed(2)} ${e.enemyId} ${e.kind} ${e.duration.toFixed(2)} d=${distXZ(p.pos, w.enemies.find((x) => x.id === e.enemyId)!.pos).toFixed(1)}`));
  let heavyTellsInFire = 0;
  let guardStrikes = 0;
  if (o.guardPip1) {
    const pl = p as unknown as { receiveHit(h: { attackerId: number; damage: number }, c: unknown): unknown };
    const orig = pl.receiveHit.bind(pl);
    pl.receiveHit = (h, c) => orig(h.attackerId !== E.id && h.damage >= 2 ? { ...h, damage: 1 } : h, c);
  }
  w.sim.events.on('enemyTelegraph', (e) => {
    if (e.enemyId !== E.id) guardStrikes++;
    if (e.enemyId !== E.id && (E.effects.length > 0 || E.boltIds().length > 0)) heavyTellsInFire++;
  });
  const dmgHits: { t: number; by: number }[] = [];
  w.sim.events.on('playerDamaged', () => void 0);
  w.sim.events.on('hit', (e) => {
    if (e.targetId === p.id && e.damage > 0) dmgHits.push({ t: w.sim.time, by: e.attackerId });
  });
  let punished = 0;
  let punishedThis = false;
  w.sim.events.on('hit', (e) => {
    if (e.attackerId === p.id && e.targetId === E.id && E.debug().act === 'recover' && !punishedThis) {
      punishedThis = true;
      punished++;
    }
  });
  /** (1) a tell's reaction delay: decent 0.25 s ± 0.04 + 0–3 frames; skilled 0–3 frames. One roll per occurrence. */
  const frames03 = () => Math.floor(rng.range(0, 4)) * DT;
  const reactDelay = () => (slow ? 0.25 + rng.range(-0.04, 0.04) + frames03() : frames03());
  const missRoll = () => slow && rng.next() < 0.2;
  /** (2) an anticipated moment's timing error: decent ± 0.08 s; skilled 0–3 frames late. */
  const anticipate = () => (slow ? rng.range(-0.08, 0.08) : frames03());
  w.sim.events.on('enemyTelegraph', (e) => {
    const tell = { t: w.sim.time, kind: e.kind, dur: e.duration, enemy: e.enemyId, miss: missRoll(), react: reactDelay() };
    tells.push(tell);
    if (e.enemyId === E.id && e.kind === 'slash') herCutMissed = tell.miss;
    const h = heavies.find((x) => x.id === e.enemyId);
    if (h) guardTell.set(h, { kind: e.kind, miss: tell.miss });
  });
  // (4) his own hits on her levitation, as he saw them land
  w.sim.events.on('hit', (e) => {
    if (e.attackerId === p.id && e.targetId === E.id && levWas) levHits += e.kind === 'fire' ? ABILITY.fire.castBreakWeight : e.kind === 'shuriken' ? 1 : 0;
  });
  /** Every cue the bot reacts to: noticed once per occurrence from its first frame; cleared when it ends. */
  const cues = new Map<unknown, { at: number; miss: boolean; from: number; told: boolean }>();
  const cueName = (key: unknown): string => (typeof key === 'string' ? key.replace(/^bolt\d+$/, 'bolt') : (key as { kind?: string }).kind === 'line' || (key as { kind?: string }).kind === 'ring' ? (key as { kind: string }).kind : 'guardOpen');
  const cueNow = new Map<unknown, boolean>();
  const track = (key: unknown, active: boolean): void => {
    if (!active) {
      cues.delete(key);
      cueNow.set(key, false);
      return;
    }
    let c = cues.get(key);
    if (!c) cues.set(key, (c = { at: w.sim.time + reactDelay(), miss: missRoll(), from: w.sim.time, told: false }));
    const on = !c.miss && w.sim.time >= c.at - 1e-9;
    if (on && !c.told) {
      c.told = true;
      o.onNotice?.(cueName(key), c.from, w.sim.time);
    }
    cueNow.set(key, on);
  };
  /** Has the bot reacted to this cue yet (false for a missed one)? perceive() must have tracked it this step. */
  const sees = (key: unknown): boolean => cueNow.get(key) === true;
  /** Track every cue on every step, BEFORE the policy's branches (so no early return can delay or skip a roll). */
  const perceive = () => {
    const d = E.debug();
    const live = new Set<unknown>();
    for (const e of E.effects) {
      live.add(e);
      track(e, true);
    }
    for (const id of E.boltIds()) {
      const key = `bolt${id}`;
      live.add(key);
      track(key, true);
    }
    // THE METEOR's MARK (a cue like her ring's: the same reaction delay and miss roll); only when o.readMeteor
    const ms = o.readMeteor ? (E as unknown as { meteorState?: () => { box: { min: Vec3; max: Vec3 }; impactAt: number } | null }).meteorState?.() ?? null : null;
    if (ms) {
      const key = `meteor${ms.impactAt}`;
      live.add(key);
      track(key, true);
    }
    for (const k of [...cues.keys()]) if ((typeof k === 'object' || (typeof k === 'string' && (k.startsWith('bolt') || k.startsWith('meteor')))) && !live.has(k)) track(k, false);
    track('burn', burningAt(p.pos));
    if (DRAGON.on) track('dragon', dragonNow !== null);
    const levNow = d.act === 'rise' || d.act === 'charge';
    if (levNow && !levWas) {
      levHits = 0;
      levMissed = false;
    }
    track('levitate', levNow);
    if (levNow && cues.get('levitate')?.miss) levMissed = true;
    levWas = levNow;
    // (2) her openings, anticipated from what he recognised
    const now = w.sim.time;
    const actNow = d.act;
    if (actNow !== herActWas) {
      const window = (end: number) => ({ end, commit: null as boolean | null });
      if (actNow === 'descend' && !levMissed) {
        const err = anticipate();
        herOpening = { ...window(now + EMPRESS.timing.descend + EMPRESS.levitate.landRecover), go: now + EMPRESS.timing.descend + (drawnArea() ? Math.abs(err) : err), kind: 'land' };
      }
      else if (actNow === 'drop') herOpening = { ...window(Infinity), go: now + Math.max(DT, anticipate()), kind: 'drop' }; // he broke it: the stun runs from her landing
      else if (actNow === 'stagger') herOpening = { ...window(now + EMPRESS.staggerTime), go: now + Math.max(DT, anticipate()), kind: 'stagger' };
      else if (actNow === 'flinch') herOpening = { ...window(now + 0.2), go: now + Math.max(DT, anticipate()), kind: 'flinch' };
      else if (actNow === 'cutRecover' && !herCutMissed) herOpening = { ...window(now + EMPRESS.twoCut.recover), go: now + Math.max(DT, anticipate()), kind: 'cut' };
      else if (actNow === 'recover' && herOpening?.kind === 'land') herOpening.end = now + EMPRESS.levitate.landRecover; // touchdown seen: the window from it
      else if (actNow === 'recover' && herOpening?.kind === 'drop') herOpening.end = Infinity;
      else if (actNow !== 'recover' && actNow !== 'descend' && herOpening?.kind !== 'window') herOpening = null;
      herActWas = actNow;
    }
    // EMPRESS-FAIR R3: her punish window opens as her attack resolves
    {
      const Ew = E as unknown as { windowOpen?: boolean; windowFrom?: number; windowUntil?: number };
      const openNow = !!Ew.windowOpen && now < (Ew.windowUntil ?? -Infinity);
      if (openNow && !winWas) {
        win.offered++;
        const dist0 = distXZ(p.pos, E.pos);
        if (dist0 <= 12) win.near++;
        if (useWindow) {
          // nothing of hers lit between them (a burning patch on the straight run)
          let lit = false;
          for (let k = 1; k <= 10 && !lit; k++) {
            const q = { x: p.pos.x + ((E.pos.x - p.pos.x) * k) / 11, y: floorY, z: p.pos.z + ((E.pos.z - p.pos.z) * k) / 11 };
            if (burningAt(q)) lit = true;
          }
          const reach = kind === 'skilled' ? 14.5 : 12;
          // (with the jump rule his own path through her low fire is no bar: he jumps it on the way in)
          const fireBars = lit && !(o.jumpFire ?? true);
          const go = !fireBars && dist0 <= reach && (kind === 'skilled' || rng.next() >= 0.3);
          if (!go) why(dist0 > reach ? 'skip: too far' : fireBars ? 'skip: fire between' : 'skip: hesitated');
          if (go && lit) why('fire between: jumps it');
          winReached = false;
          winGuarded = false;
          winWaited = false;
          const from = Ew.windowFrom ?? now;
          const W = (Ew.windowUntil ?? now) - from;
          // he swings through the window (her two-cut answers only a player in reach who is NOT attacking, after half of
          // it: a bot that keeps swinging is not answered); the skilled bot is out a little before it closes
          herOpening = { end: from + W - (kind === 'skilled' ? 0.15 : 0), commit: go, go: now + Math.max(DT, anticipate()), kind: 'window' };
          winCommitted = go;
          winLandedThis = false;
          if (go) win.attempted++;
        }
      }
      if (!openNow && winWas && herOpening?.kind === 'window') {
        if (winCommitted && !winLandedThis) why(winReached ? (winGuarded ? 'no hit: a guard by her' : 'no hit: in reach, no hit') : winGuarded ? 'no hit: a guard by her' : winWaited ? 'no hit: waited at her fire' : 'no hit: did not arrive');
        herOpening = null;
        winCommitted = false;
      }
      if (winCommitted && herOpening?.kind === 'window') {
        if (distXZ(p.pos, E.pos) <= 2.2) winReached = true;
        if (heavies.some((h) => h.alive() && distXZ(h.pos, E.pos) < 4.5 && h.view().anim !== 'recover' && h.view().anim !== 'stagger')) winGuarded = true;
      }
      if (herOpening?.kind === 'window' && now >= herOpening.end) winCommitted = false;
      winWas = openNow;
    }
    if (herOpening && !herOpening.told) {
      herOpening.told = true;
      o.onNotice?.(`open:${herOpening.kind}`, now, herOpening.go);
    }
    if (herOpening?.kind === 'drop' && (E.view() as { grounded?: boolean }).grounded && herOpening.end === Infinity) herOpening.end = now + EMPRESS.levitate.breakStun; // she landed: the stun from here
    // the guards' openings: a recovery after a strike whose tell he saw (anticipated), a stagger he caused
    for (const h of heavies) {
      const anim: string = h.alive() ? h.view().anim : '';
      const was = guardAnimWas.get(h) ?? '';
      if (anim !== was) {
        if (anim === 'recover' && guardTell.get(h) && !guardTell.get(h)!.miss) {
          const k = guardTell.get(h)!.kind;
          guardOpening.set(h, { go: now + Math.max(DT, anticipate()), end: now + (k === 'slam' ? HEAVY.cleave.recover : k === 'thrust' ? HEAVY.thrust.recover : k === 'shove' ? HEAVY.shove.recover : HEAVY.sweep.recover), commit: null, kind: k });
        } else if (anim === 'stagger') guardOpening.set(h, { go: now + Math.max(DT, anticipate()), end: now + HEAVY.staggerTime, commit: null, kind: 'stagger' });
        else if (anim !== 'recover' && anim !== 'stagger') guardOpening.delete(h);
        guardAnimWas.set(h, anim);
      }
    }
  };
  /** (2b) a hit area she has DRAWN that has not resolved (an unlit line's tell, a ring still closing) — at `q`, or any. */
  const drawnArea = (q?: Vec3): boolean => {
    for (const e of E.effects) {
      if (e.kind === 'line') {
        const L = e as LineEffect;
        if (L.lit) continue;
        if (!q) return true;
        const dx = L.b.x - L.a.x;
        const dz = L.b.z - L.a.z;
        const l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((q.x - L.a.x) * dx + (q.z - L.a.z) * dz) / l2));
        if (Math.hypot(q.x - (L.a.x + dx * t), q.z - (L.a.z + dz * t)) <= EMPRESS.line.halfWidth + 0.5) return true;
      } else {
        const R = e as RingEffect;
        if (R.done) continue;
        if (!q) return true;
        const r = E.ringRadius(R, w.sim.time);
        if (Math.abs(distXZ(q, R.centre) - r) <= EMPRESS.ring.thickness / 2 + 0.5 || distXZ(q, R.centre) < r) return true;
      }
    }
    return false;
  };
  type Opening = { go: number; end: number; commit: boolean | null; kind: string; told?: boolean };
  let herOpening: (Opening & { kind: string }) | null = null;
  let herActWas = '';
  let herCutMissed = false;
  let levWas = false;
  let levMissed = false;
  let levHits = 0;
  const guardAnimWas = new Map<unknown, string>();
  const guardTell = new Map<unknown, { kind: string; miss: boolean }>();
  const guardOpening = new Map<unknown, Opening>();
  /** (3) commit to an opening once, at its go time: timing + closing at sprint + a swipe's start-up fits with 0.1 s spare. */
  const commits = (op: Opening | null | undefined, target: Vec3): boolean => {
    if (!op) return false;
    const now = w.sim.time;
    if (now < op.go - 1e-9) return false;
    if (op.commit === null) {
      const close = Math.max(0, distXZ(p.pos, target) - 1.9) / MOVE.sprintSpeed;
      const need = close + COMBAT.swipes[0].startup + 0.1;
      op.commit = op.end === Infinity ? true : op.end - now >= need;
    }
    return op.commit;
  };
  let pips = 0;
  const pipsBy: Record<string, number> = {};
  let healEv = 0;
  let quietSince = 0;
  let longestHurtQuiet = 0;
  let gained = 0;
  let lastHpSeen = p.hp();
  w.sim.events.on('heal' as never, (e: { amount: number }) => void (healEv += e.amount));
  let crossing: { t: number; jump: boolean; ticked: boolean } | null = null;
  let jumpHeld = false;
  const fireX = { attempted: 0, jumped: 0, ticked: 0 };
  /** (a guard on the bench itself) how often the bot looked for a way out of burning ground, and how often it found one */
  const safeAsk = { asked: 0, found: 0 };
  const burnBy: Record<string, number> = {};
  let noWayOut = 0;
  let noWayOutRing = 0;
  let killedBy = '';
  const win = { offered: 0, near: 0, attempted: 0, landed: 0, hits: 0, pipsIn: {} as Record<string, number>, pipsAfter: {} as Record<string, number>, why: {} as Record<string, number> };
  const why = (k: string) => (win.why[k] = (win.why[k] ?? 0) + 1);
  let winReached = false;
  let winGuarded = false;
  let winWaited = false;
  let winWas = false;
  let winCommitted = false;
  let winLandedThis = false;
  let lastWinHitAt = -Infinity;
  const useWindow = o.useWindow ?? true;
  w.sim.events.on('hit', (e) => {
    if (e.attackerId === p.id && e.targetId === E.id && e.kind !== 'shuriken' && e.kind !== 'fire' && e.damage > 0 && herOpening?.kind === 'window' && w.sim.time < herOpening.end + 0.4) {
      win.hits++;
      lastWinHitAt = w.sim.time;
      if (!winLandedThis) {
        winLandedThis = true;
        win.landed++;
      }
    }
  });
  w.sim.events.on('hit', (e) => {
    if (e.targetId !== p.id) return;
    // a guard's hit by its ATTACK (cleave / sweep / thrust; the riposte is 'shove')
    const g = e.attackerId === E.id ? null : (heavies.find((h) => h.id === e.attackerId) ?? null);
    let by = e.attackerId === E.id ? `empress/${e.kind}` : `heavy/${(g?.debug().attack as string | null) ?? e.kind}`;
    if (e.attackerId === E.id && e.kind === 'enemyFire') {
      // which fire: a bolt, a line lighting, the ring, or a burn tick (standing in a patch)
      const src = lastSource(e.pos);
      by = `empress/${src}`;
      // (her dragon pushes him, a burn tick does not; nothing else of hers is out while it hunts)
      if (dragonNow && e.dir.y < 0.99) {
        by = 'empress/dragon';
        dragonHits += e.damage;
      }
    }
    pipsBy[by] = (pipsBy[by] ?? 0) + e.damage;
    if (by === 'empress/burn') {
      // (a meter) which of her patterns lit the patch he burned in
      const Es = E as unknown as { patchSrc?: Map<number, string> };
      const srcs = new Set<string>();
      for (const v of fire.views()) if (v.faction === 'enemy' && Math.hypot(p.pos.x - v.pos.x, p.pos.z - v.pos.z) <= v.radius) srcs.add(Es.patchSrc?.get(v.id) ?? '?');
      for (const k of srcs) burnBy[k] = (burnBy[k] ?? 0) + 1;
      if (E.effects.some((x) => x.kind === 'ring') && srcs.has('line')) burnBy['line, with a ring live'] = (burnBy['line, with a ring live'] ?? 0) + 1;
    }
    if (crossing && !crossing.ticked && by === 'empress/burn') {
      crossing.ticked = true;
      fireX.ticked++;
    }
    if (winCommitted && herOpening?.kind === 'window') win.pipsIn[by] = (win.pipsIn[by] ?? 0) + e.damage;
    if (w.sim.time - lastWinHitAt <= 2) win.pipsAfter[by] = (win.pipsAfter[by] ?? 0) + e.damage;
    if (e.killed) killedBy = by;
    o.trace?.(`  HIT ${w.sim.time.toFixed(2)} ${by} dmg ${e.damage} P(${p.pos.x.toFixed(1)},${p.pos.z.toFixed(1)}) E ${E.debug().act} mode ${p.motor.mode} last ${lastWhy} safe ${JSON.stringify(safeSpot())} heavyD ${Math.min(...w.heavies.filter((h) => h.alive()).map((h) => distXZ(h.pos, p.pos))).toFixed(1)}`);
  });
  const lastSource = (pos: Vec3): string => {
    if (E.boltIds().some((id) => {
      const pr = w.sim.projectiles.find((q) => q.id === id);
      return !!pr && distXZ(pr.view().pos, p.pos) < 1.5;
    })) return 'bolt';
    if (E.effects.some((e) => e.kind === 'ring')) return fire.burns(w.ctx(), p.pos, 'player') ? 'burn' : 'ring';
    if (fire.burns(w.ctx(), p.pos, 'player')) return 'burn';
    void pos;
    return 'line';
  };
  w.sim.events.on('playerDamaged', (e) => (pips += e.amount));
  let thrown = 0;
  let herHits = 0;
  w.sim.events.on('throw', (e) => {
    if (e.ownerId === p.id) thrown++;
  });
  w.sim.events.on('hit', (e) => {
    if (e.attackerId === p.id && e.targetId === E.id && e.kind === 'shuriken') herHits++;
  });
  let n = 0;
  let pressBerserk = false;
  /** The policy branch that produced this step's input (bench probes read it). */
  let branch = '';
  let lastAtk = -99;
  let lastThrow = -99;
  let holdCharge = 0;
  let dodgeHold = 0;
  let dodgeDir: Action[] = [];
  let sidestepUntil = -1;
  let sideSign = 1;
  let rollOutAt = -1;
  const heavies = w.heavies as unknown as HeavyActor[];
  const living = () => w.enemies.filter((e) => e.alive());

  /** Move keys (camera = toward `face`) that walk the player toward world point `to`. */
  const keysToward = (face: Vec3, to: Vec3): Action[] => {
    const yaw = yawToward(p.pos, face);
    const dx = to.x - p.pos.x;
    const dz = to.z - p.pos.z;
    const fw = forwardFromYaw(yaw);
    const rt = rightFromYaw(yaw);
    const f = dx * fw.x + dz * fw.z;
    const r = dx * rt.x + dz * rt.z;
    const out: Action[] = [];
    if (f > 0.3) out.push('forward');
    else if (f < -0.3) out.push('back');
    if (r > 0.3) out.push('right');
    else if (r < -0.3) out.push('left');
    return out;
  };
  const at = (face: Vec3, down: Action[] = [], pressed: Action[] = [], released: Action[] = []) => aimedAt(p, face, { x: face.x, y: face.y + 1.2, z: face.z }, down, pressed, released);
  const herChest = () => chestOf(E);
  const burningAt = (q: Vec3) => fire.burns(w.ctx(), q, 'player');
  /** The nearest non-burning spot within 4 m (8 directions × 1.5 / 2.5 / 3.5 m), or null. */
  const safeSpot = (avoid?: (q: Vec3) => boolean): Vec3 | null => {
    let best: Vec3 | null = null;
    let bd = Infinity;
    for (const r of [1.5, 2.5, 3.5])
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const q = { x: p.pos.x + Math.sin(a) * r, y: p.pos.y, z: p.pos.z + Math.cos(a) * r };
        if (burningAt(q) || avoid?.(q)) continue;
        // inside the rectangle he keeps to (the bench court's, or the REAL arena's courtyard from its fort record: the old
        // ± 16 / ± 14 about the origin refused every spot in her journey court, so he never walked out of burning ground there)
        if (q.x < keep.x0 || q.x > keep.x1 || q.z < keep.z0 || q.z > keep.z1) continue;
        const d = r + distXZ(q, E.pos) * 0.01;
        if (d < bd) {
          bd = d;
          best = q;
        }
      }
    return best;
  };

  const spamPolicy = (): InputState => {
    const t = E.alive() ? E : living().sort((a, b) => distXZ(a.pos, p.pos) - distXZ(b.pos, p.pos))[0];
    if (!t) return scriptedInput([]);
    const go: Action[] = distXZ(p.pos, t.pos) > 2.0 ? ['forward'] : [];
    // (the abilities bench: spam presses each owned ability as soon as it is ready)
    const extra: Action[] = [];
    if (n % 7 === 3) {
      const bv0 = abView('berserk');
      if (bv0?.unlocked && bv0.cooldown <= 0 && !bv0.active) extra.push('ability1');
      const fv0 = abView('fire');
      if (fv0?.unlocked && (fv0.charges ?? 0) >= 1) extra.push('ability2');
    }
    return n % 7 === 0 ? at(t.pos, go, ['attack']) : at(t.pos, go, extra);
  };

  const policy = (): InputState => {
    n++;
    const now = w.sim.time;
    branch = '';
    if (kind === 'spam') return spamPolicy();
    perceive();
    const d = E.debug();
    // 0. finishing a dodge roll: keep the direction for a few frames
    if (dodgeHold > 0) {
      dodgeHold--;
      return at(E.pos, dodgeDir);
    }
    // ABILITIES BENCH — the BERSERK RUSH: Berserk at once when ready; while it lasts, run at her and swing
    if (o.rush && o.berserk) {
      const rv = berserkView();
      if (rv && rv.unlocked && rv.cooldown <= 0 && !rv.active) {
        branch = 'rushPress';
        return at(E.pos, ['forward', 'sprint'], ['ability1']);
      }
      if ((rv?.active ?? 0) > 0 && E.alive()) {
        branch = 'rush';
        if (distXZ(p.pos, E.pos) > 1.9) return at(E.pos, ['forward', 'sprint']);
        if (n - lastAtk >= 5) {
          lastAtk = n;
          return at(E.pos, [], ['attack']);
        }
        return at(E.pos, []);
      }
    }
    // ABILITIES BENCH — the INVISIBLE-STANDER: a still Phase whenever ready and nothing is drawn, flying or telling
    if (o.phase) {
      const pv = abView('phase');
      const calm = E.effects.length === 0 && E.boltIds().length === 0 && !tells.some((t) => now - t.t < t.dur + 0.3);
      if (pv && pv.unlocked && (pv.charges ?? 1) >= 1 && !pv.active && calm && p.motor.grounded && p.motor.mode !== 'dodge') {
        branch = 'phaseStill';
        const i = at(E.pos, [], ['ability3']);
        i.move = { x: 0, y: 0 };
        return i;
      }
    }
    // Berserk (production): pressed once the bot has NOTICED her opening (the punish window), when it is ready
    const bv = berserkView();
    pressBerserk = !!o.berserk && !!bv && bv.unlocked && bv.cooldown <= 0 && !bv.active && (herOpening?.kind === 'land' || herOpening?.kind === 'drop' || herOpening?.kind === 'stagger' || herOpening?.kind === 'window') && commits(herOpening, E.pos) && distXZ(p.pos, E.pos) < 6;
    const invincible = (bv?.active ?? 0) > 0;
    // 1. THREATS (skipped while invincible: berserk lets him stand in it)
    if (!invincible) {
      // THE HUNTING DRAGON: from the moment he has noticed its warning until it is gone, he runs
      if (dragonNow && sees('dragon')) {
        branch = 'dragonRun';
        holdCharge = 0;
        dragonRun ??= new DragonRun(w);
        const f = forwardFromYaw(dragonRun.next(dragonNow.line[0]));
        return at({ x: p.pos.x + f.x * 10, y: floorY, z: p.pos.z + f.z * 10 }, ['forward']);
      }
      // 1a. the ring closing on him: roll outward through the flame when it is about to reach him
      for (const e of E.effects) {
        if (e.kind !== 'ring' || !sees(e)) continue;
        const ring = e as RingEffect;
        const r = E.ringRadius(ring, now);
        const dd = distXZ(p.pos, ring.centre);
        // EMPRESS-FAIR R1: in its WINDUP (a warning, not yet lit) a bot standing on its band leaves it the short way —
        // inward when inside its radius, outward when beyond — and otherwise waits for it to light (then rolls as below)
        if (ring.pending) {
          const off = dd - EMPRESS.ring.outer;
          if (Math.abs(off) <= EMPRESS.ring.thickness / 2 + 0.3 + 0.4) {
            const away = off < 0 ? -1 : 1;
            const keys = keysToward(E.pos, { x: ring.centre.x + ((p.pos.x - ring.centre.x) / (dd || 1)) * (EMPRESS.ring.outer + away * 3), y: floorY, z: ring.centre.z + ((p.pos.z - ring.centre.z) / (dd || 1)) * (EMPRESS.ring.outer + away * 3) });
            if (keys.length) return at(E.pos, keys);
          }
          continue;
        }
        if (dd < r && r - dd < 1.4 + 0.5 && !ring.hitIds.has(p.id) && rollOutAt < now) {
          rollOutAt = now + 0.6;
          dodgeDir = keysToward(E.pos, { x: p.pos.x + (p.pos.x - ring.centre.x) * 10 + 0.01, y: floorY, z: p.pos.z + (p.pos.z - ring.centre.z) * 10 });
          if (!dodgeDir.length) dodgeDir = ['back'];
          dodgeHold = 18;
          return at(E.pos, dodgeDir, ['dodge']);
        }
      }
      // 1a. THE METEOR's MARK on the top he stands on (o.readMeteor): off the top toward her court's centre — a roll
      // when he can, else a sprint — with the same reaction delay / miss as her ring
      if (o.readMeteor) {
        const mk = (E as unknown as { meteorState?: () => { box: { min: Vec3; max: Vec3 }; impactAt: number } | null }).meteorState?.() ?? null;
        if (mk && sees(`meteor${mk.impactAt}`) && p.pos.x >= mk.box.min.x - 0.4 && p.pos.x <= mk.box.max.x + 0.4 && p.pos.z >= mk.box.min.z - 0.4 && p.pos.z <= mk.box.max.z + 0.4 && p.pos.y > mk.box.min.y - 0.3) {
          const cx = (E.courtRect.x0 + E.courtRect.x1) / 2;
          const cz = (E.courtRect.z0 + E.courtRect.z1) / 2;
          const keys = keysToward(E.pos, { x: cx, y: floorY, z: cz });
          if (p.motor.mode !== 'dodge' && keys.length) {
            dodgeDir = keys;
            dodgeHold = 20;
            return at(E.pos, keys, ['dodge']);
          }
          return at(E.pos, [...(keys.length ? keys : (['forward'] as Action[])), 'sprint']);
        }
      }
      // 1b. a fire line's tell under him: step off it (away from the line, on his side)
      for (const e of E.effects) {
        if (e.kind !== 'line' || e.lit || !sees(e)) continue;
        const L = e as LineEffect;
        const dx = L.b.x - L.a.x;
        const dz = L.b.z - L.a.z;
        const l = Math.hypot(dx, dz) || 1;
        const nx = -dz / l;
        const nz = dx / l;
        const side = (p.pos.x - L.a.x) * nx + (p.pos.z - L.a.z) * nz;
        if (Math.abs(side) <= EMPRESS.line.halfWidth + 1.2) {
          const s = side >= 0 ? 1 : -1;
          const goal = { x: p.pos.x + nx * s * 4, y: floorY, z: p.pos.z + nz * s * 4 };
          const keys = keysToward(E.pos, goal);
          if (p.motor.mode !== 'dodge' && keys.length) {
            dodgeDir = keys;
            dodgeHold = 20;
            return at(E.pos, keys, ['dodge']);
          }
          return at(E.pos, [...keys, 'sprint']);
        }
      }
      // 1c. fan bolts coming at him: a sideways roll as they arrive
      for (const id of E.boltIds()) {
        if (!sees(`bolt${id}`)) continue;
        const pr = w.sim.projectiles.find((q) => q.id === id);
        if (!pr) continue;
        const v = pr.view();
        const rel = sub3(chestOf(p), v.pos);
        const sp = Math.hypot(v.vel.x, v.vel.y, v.vel.z) || 1;
        const along = (rel.x * v.vel.x + rel.y * v.vel.y + rel.z * v.vel.z) / sp;
        if (along <= 0) continue;
        const miss = Math.hypot(rel.x - (v.vel.x / sp) * along, rel.z - (v.vel.z / sp) * along);
        if (miss > 1.6) continue;
        const tti = along / sp;
        // inside the measured window (a sideways roll pressed 3–30 frames before impact clears the fan): roll ≈ 0.15 s out
        if (tti <= 0.15 && p.motor.mode !== 'dodge') {
          dodgeDir = [n % 2 ? 'left' : 'right'];
          dodgeHold = 22;
          return at(E.pos, dodgeDir, ['dodge']);
        }
      }
      // 1e. standing in burning ground: walk out first (unless a strike lands within 0.3 s — answered below)
      const imminent = tells.some((t) => !t.miss && t.kind !== 'fire' && now - t.t >= t.react && t.dur - (now - t.t) < 0.3 && t.dur - (now - t.t) > -0.1);
      if (burningAt(p.pos) && sees('burn') && !imminent) {
        const s = safeSpot();
        safeAsk.asked++;
        if (s) safeAsk.found++;
        if (s) {
          branch = 'burnOut';
          return at(E.pos, [...keysToward(E.pos, s), 'sprint']);
        }
      }
      // 1d. heavy tells / her two-cut (as the heavy bench answers them)
      const urgent = tells
        .filter((t) => {
          const e = w.enemies.find((x) => x.id === t.enemy);
          return !!e && e.alive() && !t.miss && t.kind !== 'fire' && now - t.t >= t.react && now - t.t < t.dur + 0.3;
        })
        .sort((a, b) => a.t + a.dur - (b.t + b.dur))[0];
      if (urgent) {
        const owner = w.enemies.find((x) => x.id === urgent.enemy)!;
        const left = urgent.dur - (now - urgent.t);
        // a heavy's strike reaches far (the thrust lunges 5 m): answer every heavy tell within 8 m; her two-cut within 4 m
        const close = distXZ(p.pos, owner.pos) < (owner === E ? 4 : urgent.kind === 'thrust' ? 8.5 : 5.5);
        if (close) {
          holdCharge = 0;
          if (urgent.kind === 'slam' && left > -0.15) {
            if (sidestepUntil < now) {
              sidestepUntil = now + left + 0.15;
              sideSign = n % 2 ? 1 : -1;
            }
            return at(owner.pos, [sideSign > 0 ? 'right' : 'left']);
          }
          const dodging = p.motor.mode === 'dodge';
          if ((urgent.kind === 'sweep' || urgent.kind === 'slash') && left <= LEAD * DT && left > 0 && !dodging) {
            dodgeDir = owner === E ? ['back'] : ['forward'];
            dodgeHold = 12;
            return at(owner.pos, dodgeDir, ['dodge']);
          }
          if (urgent.kind === 'thrust' && left <= LEAD * DT && left > 0 && !dodging) {
            dodgeDir = ['right'];
            dodgeHold = 12;
            return at(owner.pos, dodgeDir, ['dodge']);
          }
          if (left > 0) return at(owner.pos, distXZ(p.pos, owner.pos) < 3 ? ['back'] : []);
        }
      }
    }
    // 2. OFFENCE
    const dE = distXZ(p.pos, E.pos);
    const cooled = now - lastThrow >= COMBAT.throwCooldown + 0.02;
    // 2a-FIRE (abilities bench): Fire at her NOTICED levitation — a tap (or a level-3 release when charged and held)
    if (o.fire && (d.act === 'rise' || d.act === 'charge') && sees('levitate') && dE <= 22) {
      const fv = abView('fire');
      if (fireHold) {
        fireHold = false;
        branch = 'levitateFire';
        return aimedAt(p, E.pos, herChest(), [], [], ['ability2']);
      }
      // ONE press per cast: not while a press is waiting for its bolt, nor inside the kit's cooldown between casts after
      // the last bolt left (the AbilityView's cooldown is the charge refill there) — otherwise fall through to the shurikens
      const fireFree = now - lastFirePress > ABILITY.fire.startup + 0.1 && now - lastFireLaunch >= ABILITY.fire.cooldown / (berserkView()?.active ? ((ABILITY.berserk as { attackRate?: number }).attackRate ?? 1) : 1) + 2 * DT;
      if (fv && fv.unlocked && (fv.charges ?? 0) >= 1 && fireFree && (fv as { charging?: number }).charging === undefined) {
        lastFirePress = now;
        branch = 'levitateFire';
        return aimedAt(p, E.pos, herChest(), [], ['ability2']);
      }
    }
    // 2a. break a levitation with shurikens (lock-on first so the auto-target does not pick a heavy) — once NOTICED
    if ((d.act === 'rise' || d.act === 'charge') && sees('levitate') && p.hud().shuriken >= EMPRESS.levitate.breakShurikens - levHits && dE <= 19 && cooled) {
      const lockOnHer = (p.hud() as { lockOn?: Vec3 | null }).lockOn;
      if (!lockOnHer || distXZ(lockOnHer, E.pos) > 1) {
        lastThrow = now - COMBAT.throwCooldown + 2 * DT;
        branch = 'levitateThrow';
        return aimedAt(p, E.pos, herChest(), [], ['lock']);
      }
      lastThrow = now;
      branch = 'levitateThrow';
      return aimedAt(p, E.pos, herChest(), [], ['throw']);
    }
    // 2b. punish her when she is open
    // (an anticipated opening: he may start closing at the predicted moment even a little before it opens; he swings
    // only once it is open)
    const open = d.act === 'recover' || d.act === 'drop' || d.act === 'stagger' || d.act === 'cutRecover' || d.act === 'flinch' || (herOpening?.kind === 'window' && now < herOpening.end);
    const guarded = heavies.some((h) => h.alive() && distXZ(h.pos, E.pos) < 4.5 && h.view().anim !== 'recover' && h.view().anim !== 'stagger');
    if ((open || d.act === 'descend') && herOpening && E.alive() && !guarded && commits(herOpening, E.pos)) {
      branch = 'punishHer';
      if (dE > 1.9) {
        // (2b) never INTO a drawn hit area that has not resolved: wait at its edge
        const step = { x: p.pos.x + ((E.pos.x - p.pos.x) / dE) * 1.2, y: floorY, z: p.pos.z + ((E.pos.z - p.pos.z) / dE) * 1.2 };
        if (drawnArea(step)) {
          if (herOpening?.kind === 'window') winWaited = true;
          return at(E.pos, []);
        }
        return at(E.pos, ['forward', 'sprint']);
      }
      if (!open) return at(E.pos, []);
      const left = herOpening.end === Infinity ? EMPRESS.levitate.breakStun : herOpening.end - now;
      if (holdCharge > 0) {
        holdCharge += DT;
        if (holdCharge >= 0.95 || left < 0.25) {
          holdCharge = 0;
          return at(E.pos, [], [], ['attack']);
        }
        return at(E.pos, ['attack']);
      }
      if (kind === 'skilled' && left >= 1.1) {
        holdCharge = DT;
        return at(E.pos, ['attack'], ['attack']);
      }
      if (n - lastAtk >= 9) {
        lastAtk = n;
        return at(E.pos, [], ['attack']);
      }
      return at(E.pos, []);
    }
    holdCharge = 0;
    // she has STARTED NOTHING for 3 s (standing in her move state — cornered, nothing she can cast at him this close):
    // he closes and cuts, as a player would (never into a drawn area; her own two-cut is the answer he risks)
    if ((o.closeIdle ?? true) && d.act === 'move' && (d.actT ?? 0) >= 3 && E.alive() && Math.abs(E.pos.y - p.pos.y) < 1.2 && !E.effects.length && !E.boltIds().length) {
      const dI = distXZ(p.pos, E.pos);
      if (dI < 9) {
        branch = 'closeIdle';
        if (dI > 1.9) {
          const step = { x: p.pos.x + ((E.pos.x - p.pos.x) / dI) * 1.2, y: floorY, z: p.pos.z + ((E.pos.z - p.pos.z) / dI) * 1.2 };
          if (!drawnArea(step)) return at(E.pos, ['forward', 'sprint']);
        } else if (n - lastAtk >= 9) {
          lastAtk = n;
          return at(E.pos, [], ['attack']);
        }
      }
    }
    // her fire is in the air: no swing now (a swing's recovery would eat the roll) — hold, keep the heavies off
    if (E.boltIds().length > 0 || E.effects.length > 0) {
      const nh = heavies.filter((h) => h.alive()).sort((a, b) => distXZ(a.pos, p.pos) - distXZ(b.pos, p.pos))[0];
      if (nh && distXZ(nh.pos, p.pos) < 3) return at(nh.pos, ['back']);
      return at(E.pos, []);
    }
    // 2c. HEAVIES FIRST (the heavy bench's way): punish an open heavy — a charge spin into a long recovery, else the
    // combo — and otherwise hold 2.4–3.0 m from the nearest one, waiting for its strike to answer and punish
    const liveH = heavies.filter((h) => h.alive());
    const hOpen = liveH.filter((h) => (h.view().anim === 'recover' || h.view().anim === 'stagger') && commits(guardOpening.get(h), h.pos) && !burningAt(h.pos)).sort((a, b) => distXZ(a.pos, p.pos) - distXZ(b.pos, p.pos))[0];
    if (hOpen && ((o.guardPlay ?? 'escort') === 'hunt' || distXZ(hOpen.pos, p.pos) < 4.5)) {
      const hop = guardOpening.get(hOpen)!;
      // HEAVY-GUARD (the flanker rule): a guard's RECOVERY is punished from BEHIND it — it does not turn while it
      // recovers, and its front takes × 0.6 — a stagger from wherever he stands
      {
        const hy = hOpen.yaw;
        const rel = Math.atan2(p.pos.x - hOpen.pos.x, p.pos.z - hOpen.pos.z) - hy;
        const offFront = Math.abs(Math.atan2(Math.sin(rel), Math.cos(rel))) > (60 * Math.PI) / 180;
        if (hop.kind !== 'stagger' && !offFront) {
          const side = Math.sin(rel) >= 0 ? 1 : -1;
          const back = { x: hOpen.pos.x + Math.sin(hy + side * 2.4) * 1.4, y: p.pos.y, z: hOpen.pos.z + Math.cos(hy + side * 2.4) * 1.4 };
          if (!burningAt(back)) return at(back, ['forward', 'sprint']);
        }
      }
      if (distXZ(hOpen.pos, p.pos) > 1.9) return at(hOpen.pos, ['forward']);
      const left = hop.end - now;
      if (holdCharge > 0) {
        holdCharge += DT;
        if (holdCharge >= 0.95 || left < 0.25) {
          holdCharge = 0;
          return at(hOpen.pos, [], [], ['attack']);
        }
        return at(hOpen.pos, ['attack']);
      }
      if (hop.kind !== 'stagger' && left >= 1.1) {
        holdCharge = DT;
        return at(hOpen.pos, ['attack'], ['attack']);
      }
      if (n - lastAtk >= 9) {
        lastAtk = n;
        return at(hOpen.pos, [], ['attack']);
      }
      return at(hOpen.pos, []);
    }
    holdCharge = 0;
    if (liveH.length && (o.guardPlay ?? 'escort') === 'hunt') {
      const h = liveH.sort((a, b) => distXZ(a.pos, p.pos) - distXZ(b.pos, p.pos))[0];
      const dh = distXZ(p.pos, h.pos);
      if (dh > 3.0) {
        const step = { x: p.pos.x + (h.pos.x - p.pos.x) * 0.25, y: p.pos.y, z: p.pos.z + (h.pos.z - p.pos.z) * 0.25 };
        if (!burningAt(step)) return at(h.pos, ['forward']);
      }
      if (dh < 2.4) return at(h.pos, ['back']);
      return at(h.pos, []);
    }
    // a spot ~5 m from her, as far from the heavies as it can be (≥ 7 m), not burning, inside the court
    const live = heavies.filter((h) => h.alive());
    let best: Vec3 | null = null;
    let bs = -Infinity;
    for (const r of [4.5, 6, 8])
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const q = { x: E.pos.x + Math.sin(a) * r, y: floorY, z: E.pos.z + Math.cos(a) * r };
        if (!inKeep(q) || burningAt(q)) continue;
        const hd = live.length ? Math.min(...live.map((h) => distXZ(h.pos, q))) : 99;
        const sc = Math.min(hd, 8) * 2 - distXZ(q, p.pos) * 0.4 - r * 0.3;
        if (sc > bs) {
          bs = sc;
          best = q;
        }
      }
    if (best && distXZ(best, p.pos) > 0.8) return at(E.pos, [...keysToward(E.pos, best), ...(distXZ(best, p.pos) > 4 ? (['sprint'] as Action[]) : [])]);
    return at(E.pos, []);
  };

  /** Never walk INTO burning ground (a roll through it is fine: i-frames; standing in it the policy walks out). */
  let lastWhy = '';
  const guarded = (i: InputState): InputState => {
    if (pressBerserk) i.pressed.ability1 = true;
    pressBerserk = false;
    // ABILITIES BENCH — the CHARGED Fire: with 3 charges and nothing pressing, start a hold and keep it (upper body only:
    // he moves, dodges and runs while it charges); the levitation branch releases it
    if (o.fire === 'charged' && kind !== 'spam') {
      const fv = abView('fire');
      if (!fireHold && fv && (fv.charges ?? 0) >= 3 - 1e-6 && !i.pressed.attack && !i.pressed.throw && !i.pressed.ability2 && !i.released.ability2) {
        fireHold = true;
        i.pressed.ability2 = true;
      }
      if (fireHold && !i.released.ability2) i.down.ability2 = true;
    }
    lastWhy = Object.keys(i.down).filter((k) => i.down[k as Action]).join('+') + '|' + Object.keys(i.pressed).filter((k) => i.pressed[k as Action]).join('+');
    if (kind === 'spam' || i.pressed.dodge || p.motor.mode === 'dodge') return i;
    const grounded = p.motor.grounded;
    const inFire = burningAt(p.pos);
    // EMPRESS-FAIR LOW FIRE (the user: "you can jump over any orange colour on the ground"): her ground fire is jumpable
    if (o.jumpFire ?? true) {
      // a crossing ends once he is out of it, on the ground, nothing burning ahead
      if (crossing && grounded && !inFire && w.sim.time - crossing.t > 0.3) crossing = null;
      if (jumpHeld && !grounded) i.down.jump = true; // a held jump (clears 0.6 m)
      if (grounded) jumpHeld = false;
      // (2) burning ground under him (lit under him, or after a mistimed crossing): out by the shortest way, jumping
      if (inFire) {
        // (a meter) no way out within 4 m that does not burn — with her ring closing too?
        if (!safeSpot()) {
          noWayOut++;
          if (E.effects.some((x) => x.kind === 'ring' && !(x as RingEffect).pending)) noWayOutRing++;
        }
        if (grounded && sees('burn')) {
          i.pressed.jump = true;
          i.down.jump = true;
          jumpHeld = true;
        }
        return i;
      }
      const d0 = moveDirWorld(i);
      if (!d0.x && !d0.z) return i;
      const ahead0 = { x: p.pos.x + d0.x * 0.9, y: p.pos.y, z: p.pos.z + d0.z * 0.9 };
      if (!burningAt(ahead0) || !grounded) return i;
      // (1) crossing low fire: a held jump at its edge, with his usual miss rate (the average bot mistimes 1 in 5: he walks in)
      if (!crossing) {
        crossing = { t: w.sim.time, jump: kind === 'skilled' || rng.next() >= 0.2, ticked: false };
        fireX.attempted++;
        if (crossing.jump) fireX.jumped++;
      }
      if (crossing.jump) {
        i.pressed.jump = true;
        i.down.jump = true;
        jumpHeld = true;
      }
      return i;
    }
    if (inFire) return i;
    const d = moveDirWorld(i);
    if (!d.x && !d.z) return i;
    const ahead = { x: p.pos.x + d.x * 0.9, y: p.pos.y, z: p.pos.z + d.z * 0.9 };
    if (!burningAt(ahead)) return i;
    i.move = { x: 0, y: 0 };
    for (const a of ['forward', 'back', 'left', 'right', 'sprint'] as Action[]) i.down[a] = false;
    return i;
  };
  let t = 0;
  let distSum = 0;
  // the real arena's ward meters (from its fort record; the gate controller emits `gate` as the ring rises and falls)
  const fortRec = o.arena ? o.arena.forts.find((f) => f.bossSpawnId === o.arena!.spawns.enemies.find((s) => s.kind === 'shogun')!.id) ?? null : null;
  const wardBoxes = fortRec?.wards ?? [];
  let wardsStanding = false;
  if (fortRec) w.sim.events.on('gate', (e) => {
    if (e.fortId === fortRec.id && !(e as { seal?: boolean }).seal) wardsStanding = e.closed;
  });
  const nearWard = (m: number) => wardBoxes.some((b) => p.pos.x >= b.min.x - m && p.pos.x <= b.max.x + m && p.pos.z >= b.min.z - m && p.pos.z <= b.max.z + m && p.pos.y + 1 >= b.min.y && p.pos.y <= b.max.y);
  let wardUp = 0;
  let atWard = 0;
  let outside = 0;
  let distN = 0;
  let lastAct = '';
  let started = 0;
  let lastTrace = '';
  const maxT = o.maxTime ?? 180;
  /** Seconds a guard's body has held him up in his run, and how often that went past 0.3 s. */
  let heldT = 0;
  let guardInWay = 0;
  const touching = (h: Actor): boolean => {
    const a = p.bounds();
    const b = h.bounds();
    const gap = (k: 'x' | 'y' | 'z') => Math.max(0, a.min[k] - b.max[k], b.min[k] - a.max[k]);
    return gap('y') === 0 && Math.hypot(gap('x'), gap('z')) <= 0.2;
  };
  o.setup?.(w);
  lastHpSeen = p.hp(); // (setup may have changed his hearts: that is no heart that came back)
  for (let k = 0; k < Math.round(maxT / DT) && E.alive() && p.alive(); k++) {
    if (reserve && E.bossInfo().phase === 2) {
      w.sim.actors.push(reserve);
      reserve.notice(w.ctx(), { ...p.pos }, 'boss');
      reserve = null;
    }
    if (DRAGON.on) {
      dragonNow = huntDragonOf(E);
      if (!dragonNow) dragonRun = null;
    }
    const input = guarded(policy());
    o.onInput?.(w, input, branch);
    const from = { ...p.pos };
    w.step(input);
    if (branch === 'dragonRun') {
      const asked = moveDirWorld(input);
      const crawls = distXZ(from, p.pos) / DT < 0.5 * MOVE.runSpeed * Math.hypot(asked.x, asked.z);
      const was = heldT;
      heldT = crawls && w.heavies.some((h) => h.alive() && touching(h)) ? heldT + DT : 0;
      if (was <= 0.3 && heldT > 0.3) guardInWay++;
    } else heldT = 0;
    o.onStep?.(w);
    if (p.hp() > lastHpSeen) gained += p.hp() - lastHpSeen;
    if (p.hp() < lastHpSeen) quietSince = w.sim.time;
    if (p.hp() < p.maxHp() && p.alive()) longestHurtQuiet = Math.max(longestHurtQuiet, w.sim.time - quietSince);
    else quietSince = w.sim.time;
    lastHpSeen = p.hp();
    t += DT;
    if (hasBeads && E.alive()) {
      const b = Eb.inkBeads!();
      if (b > lastBeads) beadsEarned += b - lastBeads;
      lastBeads = b;
      if (Eb.beadAccess ? Eb.beadAccess.call(E) : Eb.inPlayerBreak!.call(E)) {
        breakWindow += DT;
        if (b > 0) beadWindow += DT;
      }
    }
    if (E.alive()) {
      distSum += distXZ(E.pos, p.pos);
      if (fortRec) {
        if (wardsStanding) {
          wardUp += DT;
          if (nearWard(1)) atWard += DT;
        }
        const c = fortRec.courtyard;
        if (p.pos.x < c.min.x || p.pos.x > c.max.x || p.pos.z < c.min.z || p.pos.z > c.max.z) outside += DT;
      }
      distN++;
      const a = E.debug().act;
      if (a === 'recover' && lastAct !== 'recover') punishedThis = false;
      if (a === 'rise' && lastAct !== 'rise') started++;
      lastAct = a;
    }
    if (o.trace) {
      const d = E.debug();
      const s = `${d.act}`;
      if (s !== lastTrace) o.trace(`${w.sim.time.toFixed(2)} ${s} E(${E.pos.x.toFixed(1)},${E.pos.y.toFixed(1)},${E.pos.z.toFixed(1)}) P(${p.pos.x.toFixed(1)},${p.pos.z.toFixed(1)}) d=${distXZ(E.pos, p.pos).toFixed(1)} cd? choice=${JSON.stringify(d.lastChoice)} hp=${E.hp()}`);
      lastTrace = s;
    }
  }
  return {
    won: !E.alive(),
    died: !p.alive(),
    wardUp,
    atWard,
    outside,
    diedAtWard: !p.alive() && nearWard(1.5),
    t,
    pipsLost: pips,
    pipsBy,
    win,
    fireX,
    safeAsk,
    idleMax: (E.stats as { idleMax?: number }).idleMax ?? 0,
    tells: (E as unknown as { tellBook?: () => { published: number; delivered: number; cancelled: number; live: number; double: number } }).tellBook?.() ?? null,
    burnBy,
    noWayOut: noWayOut * DT,
    noWayOutRing: noWayOutRing * DT,
    empressHp: E.hp(),
    heaviesKilled: heavies.filter((h) => !h.alive()).length,
    casts: E.stats.casts.fan + E.stats.casts.line + E.stats.casts.ring,
    castsBy: { fan: E.stats.casts.fan, line: E.stats.casts.line, ring: E.stats.casts.ring },
    dragons: E.stats.dragons,
    dragonHits,
    dragonEnds: { ...E.stats.dragonEnds },
    guardInWay,
    started,
    breaks: E.stats.breaks,
    shurikensThrown: thrown,
    shurikenHitsOnHer: herHits,
    berserks,
    deflected,
    meanDist: distN ? distSum / distN : 0,
    dashesPerMin: (E.stats.dashes / Math.max(1e-9, t)) * 60,
    hopsPerMin: (E.stats.hops / Math.max(1e-9, t)) * 60,
    punished,
    heavyTellsInFire,
    guardStrikes,
    fires,
    phases,
    beadsEarned: hasBeads ? beadsEarned : NaN,
    beadsTaken: hasBeads ? beadsTaken : NaN,
    beadWindow: hasBeads ? beadWindow : NaN,
    breakWindow: hasBeads ? breakWindow : NaN,
    beadTimes,
    killedBy,
    regenPips: gained - healEv,
    longestHurtQuiet,
    closestGap: (() => {
      let g = Infinity;
      for (let i = 0; i < dmgHits.length; i++) for (let j = i + 1; j < dmgHits.length; j++) if (dmgHits[i].by !== dmgHits[j].by) g = Math.min(g, Math.abs(dmgHits[i].t - dmgHits[j].t));
      return g;
    })(),
  };
}

void isHeavy;
void HEAVY;
