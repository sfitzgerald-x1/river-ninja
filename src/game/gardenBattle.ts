// THE BATTLE IN THE TEMPLE's GARDEN, THE GAME's SIDE. Owned by the captain. WHO and WHERE is the level's (world/journey/palace/gardenBattle.ts), WHEN is the
// runner's (mechanics/enemies/battle.ts, through battles.ts); here it is done: the reds of act 1 come down the walls, the Berserker's gate opens and he comes in
// over it with his company, whoever is left as he falls goes, and all of it is as before when the battle starts over. No Three.js, no DOM.
//
// ACTS 1 AND 2 ONLY. Act 3's whites cannot come down a wall yet (WallWave takes reds), nor has its sorcerer anybody who lets him warp in: a level with it is refused.
//
// HIS GATE's TWO LEAVES are taken out of the level before the Sim is built (`prepareGardenGate`), or they would stand in the static ground for good. While the
// gate is shut they are dynamic solids. THAT LIST HAS ANOTHER OWNER (GateController): whoever composes it anew has to ask `solids()` too.
//
// TIME STANDS STILL while he comes in (bossEntrance.ts): the caller does not step the sim, only he is updated here and his people are led to their places.
import type { Actor, CharacterView, EnemySpawn, Level, SimContext, Solid } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { clamp, copy3, dist3, lerp3, type Vec3 } from '../core/math';
import type { Sim } from '../core/sim';
import { isNinja, squadsOf, type NinjaActor } from '../mechanics/enemies';
import type { BattleStep, Member } from '../mechanics/enemies/battle';
import { WallWave, type DescentPoint } from '../mechanics/enemies/wallWave';
import { GARDEN_PEOPLE, gardenStage, type GardenArrival, type GardenStage } from '../world/journey/palace/gardenBattle';
import type { HeartBattles } from './battles';
import { BossEntrance, type BossEntranceSpec, type EntranceBeat } from './bossEntrance';

/** The act that opens with an entrance: the Berserker's. */
const ACT = 2;
/** s an entrance lasts at least. */
export const SHOT_S = 2.3;
/** The eye stands so many m before the place he lands on, so high over it, and looks at him so high. */
const EYE = { ahead: 3.4, up: 0.72, at: 1.55 } as const;
/** His landing shakes the picture. */
const BEAT: EntranceBeat = { jolt: { at: 0.46, duration: 0.1, amount: 0.2 } };
/** The part of the entrance in which his people walk to their places. */
const WALK = { from: 0.15, till: 0.75 } as const;
/** m/s from which one of them is drawn running. */
const RUNS_FROM = 3;
/** s in which one who breaks off fades away. */
export const LEAVE_S = 1.6;

export interface GardenSetup {
  stage: GardenStage;
  /** the two shut leaves, as the level had them */
  gateSolids: Solid[];
}

/** BEFORE `new Sim(level)`: takes the leaves of the Berserker's gate out of the level. Null: it has no garden battle, and nothing is touched. */
export function prepareGardenGate(level: Level): GardenSetup | null {
  const stage = gardenStage(level);
  if (!stage) return null;
  const acts = level.battles!.find((b) => b.groupId === stage.groupId)!.acts!.length;
  if (acts > ACT) throw new Error(`the garden's battle: the game can show ${ACT} acts, not ${acts}`);
  const gateSolids = level.solids.filter((s) => s.tag === stage.gate.tag);
  level.solids = level.solids.filter((s) => s.tag !== stage.gate.tag);
  return { stage, gateSolids };
}

export interface GardenBattleOptions {
  sim: Sim;
  setup: GardenSetup;
  battles: Pick<HeartBattles, 'held' | 'holdEntrance' | 'releaseEntrance'>;
  /** Spawn these exactly as at a load, into the sim at once. */
  spawn(spawns: EnemySpawn[]): void;
  /** This one stands somewhere else at once (drawn there, not sliding there). */
  placed?(id: number): void;
  /** The Berserker's gate has opened or shut; also told once at the start if it stands open then. */
  onGateChange?(open: boolean): void;
  /** The pagoda's lights: false once none of the three balcony archers (GARDEN_PEOPLE.tower) lives, true again on reset/death. */
  onPagodaLit?(lit: boolean): void;
  /** Entrances he has watched already (RunSave.seenEntrances). */
  seen?: Iterable<string>;
  reducedMotion?: boolean;
}

export interface GardenBattle {
  readonly entrance: BossEntrance;
  /** Whoever comes in with the entrance: the picture says that he is there, so no "!" hangs over him. */
  readonly entranceActors: ReadonlySet<number>;
  /** Ids of all who come later than the load: none of them is a spawn of the level. */
  readonly latecomers: ReadonlySet<number>;
  /** The leaves that stand now: for whoever composes the dynamic solids. */
  solids(): readonly Solid[];
  readonly gateOpen: boolean;
  readonly pagodaLit: boolean;
  /** `BattleHost.onStep`: what the runner asks for in this step, right after the sim's. */
  onStep(out: BattleStep, ctx: SimContext): void;
  /** Once per fixed step BEFORE the sim's, with the raw input. `still`: do not step the sim now. `ended`: the entrance is over with this step
   *  (give the player his camera back: `entrance.applyCamera`). */
  stepEntrance(input: SimContext['input'], dt: number, tapSkip?: boolean): { still: boolean; ended: boolean };
  /** What the picture shows of one who is led in or fades away: his own view does not know of it. */
  pose(v: CharacterView): void;
  /** `BattleHost.onReset`: it has started over while the player lives. */
  onReset(groupId: number): void;
  /** `BattleHost.onRewind`: his death takes the world back. */
  rewind(): void;
}

/** One of the company on his way in; `t`: s he has walked. */
interface Cue { man: Actor; from: Vec3; to: Vec3; anim: 'walk' | 'run'; u: number; t: number }
/** The entrance under way. `secs`: how long his own part takes, `t`: how much of it has run. */
interface Shown { keeper: Member; secs: number; t: number; cues: Map<number, Cue> }

export function createGardenBattle(opts: GardenBattleOptions): GardenBattle {
  const { sim, battles } = opts, { stage, gateSolids } = opts.setup, { groupId } = stage;
  const entry = stage.entrances[ACT], company = stage.arrivals[ACT] ?? [];
  const battle = sim.level.battles?.find((b) => b.groupId === groupId);
  if (!entry || !battle) throw new Error('the garden\'s battle: its second act is not on this level');
  const latecomers: ReadonlySet<number> = new Set([...(battle.waves ?? []).flatMap((w) => w.ids), ...(battle.acts ?? []).flatMap((a) => a.company ?? [])]);
  const entranceActors: ReadonlySet<number> = new Set([entry.keeper, ...company.map((a) => a.id)]);
  const descents: DescentPoint[] = stage.descents.map((d) => ({ top: d.top, floor: d.foot, yaw: d.yaw }));

  /** Pairs that have been called and have no place on a wall yet. Once they stand there, each red is led by his own wave (wallWave.ts). */
  let choosing: { ids: readonly number[]; wave: WallWave }[] = [];
  /** Who has broken off, and for how many s. */
  const leaving = new Map<number, { man: Actor; t: number }>();
  let shown: Shown | null = null;
  let open = false;
  let lit = true;

  const won = (): boolean => battles.held.won.has(groupId);
  /** (made anew: whoever starts a battle over replaces the sim's list of actors within the step) */
  const context = (dt = FIXED_DT): SimContext => sim.context(emptyInput(), dt);
  const inSim = (id: number): Actor | undefined => sim.actors.find((a) => a.id === id && a.faction === 'enemy');

  // ---------------------------------------------------------------- his gate
  function setGateOpen(next: boolean): void {
    const others = sim.physics.dynamicSolids().filter((s) => !gateSolids.includes(s));
    sim.physics.setDynamicSolids(next ? others : [...others, ...gateSolids]);
    if (open === next) return;
    open = next;
    opts.onGateChange?.(next);
  }
  function setPagodaLit(next: boolean): void {
    if (lit === next) return;
    lit = next;
    opts.onPagodaLit?.(next);
  }
  const towerLives = (): boolean => GARDEN_PEOPLE.tower.some((id) => { const a = inSim(id); return !!a && a.hp() > 0; });
  const hasPagodaRule = 'groundWhileAlive' in battle && Boolean((battle as { groundWhileAlive?: unknown }).groundWhileAlive);
  const pagodaShouldLight = (): boolean => !hasPagodaRule || (!won() && towerLives());

  // ---------------------------------------------------------------- who comes and goes
  function bringIn(spawn: EnemySpawn): Actor {
    opts.spawn([spawn]);
    const man = inSim(spawn.id);
    if (!man) throw new Error(`the garden's battle: nobody came in as ${spawn.id}`);
    opts.placed?.(spawn.id);
    return man;
  }
  /** One of the Berserker's people, behind the gate or at the walk's end; or he who stands there already. */
  const arrive = (a: GardenArrival): Actor => inSim(a.id) ?? bringIn({ id: a.id, kind: 'ninja', class: a.class, pos: copy3(a.from), yaw: a.yaw, groupId });

  /** Out of the sim for good, with everything they hold. */
  function remove(who: ReadonlySet<Actor>): void {
    if (!who.size) return;
    const ctx = context(), squads = squadsOf(sim.physics);
    for (const a of who) {
      a.retire?.(ctx);
      for (const sq of squads) {
        sq.release(a.id);
        sq.members.delete(a.id);
      }
    }
    sim.actors = sim.actors.filter((a) => !who.has(a));
  }

  /** A pair is called: they stand up on a wall as soon as two places fit, and leap down in his view. */
  function callWave(ids: readonly number[]): void {
    // (the game's spawner puts him into the sim itself: see stepWaves)
    const make = (s: EnemySpawn): NinjaActor => {
      const red = bringIn({ ...s, class: stage.classOf(s.id) });
      if (!isNinja(red)) throw new Error(`the garden's battle: ${s.id} is no red, and only reds come down a wall`);
      return red;
    };
    choosing.push({ ids, wave: new WallWave({ groupId, ids, points: descents }, make) });
  }
  function stepWaves(ctx: SimContext): void {
    if (!choosing.length) return;
    const own: SimContext = { ...ctx, actors: sim.actors, spawnActor: () => undefined }; // (he is in already)
    for (const { wave } of choosing) wave.step(own);
    choosing = choosing.filter(({ wave }) => !wave.members.length);
  }

  /** They fight no more (the runner holds them back from now on): each fades where he stands. */
  function breakOff(ids: readonly number[]): void {
    choosing = choosing.filter((c) => !c.ids.some((id) => ids.includes(id)));
    for (const id of ids) {
      const man = inSim(id);
      if (man && man.hp() > 0) leaving.set(id, { man, t: 0 });
    }
  }
  function stepLeaving(dt: number): void {
    const gone = new Set<Actor>();
    for (const [id, l] of leaving) {
      l.t += dt;
      const fell = !(l.man.hp() > 0); // (he was struck down on his way: his body stays, as anybody's)
      if (!fell && l.t < LEAVE_S - 1e-9) continue;
      leaving.delete(id);
      if (!fell) gone.add(l.man);
    }
    remove(gone);
  }

  // ---------------------------------------------------------------- the entrance
  const put = (man: Actor, p: Vec3, vel: Vec3 = { x: 0, y: 0, z: 0 }): void => {
    Object.assign(man.pos, p);
    Object.assign(man.vel, vel);
  };
  /** His people stand where their way ends. */
  function settle(cues: ReadonlyMap<number, Cue>): void {
    for (const c of cues.values()) {
      put(c.man, c.to);
      c.u = 1;
    }
  }
  const entrance = new BossEntrance({
    seen: opts.seen,
    reducedMotion: opts.reducedMotion,
    hooks: {
      onStep: (_spec, progress, dt) => {
        if (!shown) return;
        // (only as long as his own part: after it he would already fight)
        if (shown.t < shown.secs - 1e-9) {
          shown.t += dt;
          // (the clock moves on by next to nothing: he advances his pose only when it has moved since his last step)
          shown.keeper.update({ ...context(dt), time: sim.time + shown.t * 1e-6 });
        }
        const x = clamp((progress - WALK.from) / (WALK.till - WALK.from), 0, 1), u = x * x * (3 - 2 * x);
        for (const c of shown.cues.values()) {
          if (u <= 0 || c.u >= 1) continue;
          const p = lerp3(c.from, c.to, u), was = c.man.pos;
          put(c.man, p, u < 1 ? { x: (p.x - was.x) / dt, y: (p.y - was.y) / dt, z: (p.z - was.z) / dt } : undefined);
          c.u = u;
          c.t += dt;
        }
      },
      onSkip: () => {
        if (!shown) return;
        shown.keeper.skipEnter?.(context());
        settle(shown.cues);
      },
      onEnd: () => {
        if (!shown) return;
        const { cues, keeper } = shown;
        shown = null;
        settle(cues);
        battles.releaseEntrance(context(), groupId);
        for (const id of [keeper.id, ...cues.keys()]) opts.placed?.(id);
      },
    },
  });

  /** The runner has opened act 2: his gate opens, his people come out through it, and he comes in over it. */
  function begin(): void {
    const { keeper: id, from, to, yaw } = entry!;
    setGateOpen(true);
    const walk = (WALK.till - WALK.from) * SHOT_S;
    const cues = new Map(company.map((a): [number, Cue] => {
      const man = arrive(a), start = copy3(man.pos);
      return [a.id, { man, from: start, to: copy3(a.to), anim: dist3(start, a.to) / walk > RUNS_FROM ? 'run' : 'walk', u: 0, t: 0 }];
    }));
    const keeper = inSim(id) as Member | undefined, ctx = context();
    battles.holdEntrance(ctx, groupId); // (after they are in: it holds whoever is there)
    const secs = keeper?.enter?.(ctx, copy3(from), copy3(to)) ?? 0;
    if (!keeper || !(secs > 0)) {
      // (he cannot come in: no shot, and the fight goes on)
      settle(cues);
      battles.releaseEntrance(context(), groupId);
      return;
    }
    opts.placed?.(id);
    shown = { keeper, secs, t: 0, cues };
    const spec: BossEntranceSpec = {
      id: 'garden-berserker',
      keeperId: id,
      camPos: { x: to.x + Math.sin(yaw) * EYE.ahead, y: to.y + EYE.up, z: to.z + Math.cos(yaw) * EYE.ahead },
      lookAt: { x: to.x, y: to.y + EYE.at, z: to.z },
      duration: Math.max(SHOT_S, secs),
    };
    entrance.trigger(spec, BEAT);
    sim.events.emit('bossEntrance', spec);
  }
  /** Broken off, not ended: nobody is put anywhere, and one he has not seen to its end counts as not seen. (The sim stands while it plays, so in
   *  the game nothing starts the battle over meanwhile.) */
  function cancelEntrance(): void {
    shown = null; // (its hooks have nothing left to do)
    const spec = entrance.current;
    if (!spec) return;
    const known = entrance.seen.has(spec.id);
    entrance.seen.add(spec.id); // (only a known one can be cut short)
    entrance.requestSkip();
    if (!known) entrance.seen.delete(spec.id);
  }

  /** As before the first act. Won, his gate stays open. */
  function startOver(): void {
    cancelEntrance();
    choosing = [];
    leaving.clear();
    remove(new Set(sim.actors.filter((a) => a.faction === 'enemy' && latecomers.has(a.id))));
    setGateOpen(won());
    setPagodaLit(!hasPagodaRule || !won());
  }

  setGateOpen(won());
  setPagodaLit(pagodaShouldLight());
  return {
    entrance,
    entranceActors,
    latecomers,
    solids: () => (open ? [] : gateSolids),
    get gateOpen() {
      return open;
    },
    get pagodaLit() {
      return lit;
    },
    onStep(out, ctx) {
      stepLeaving(ctx.dt);
      const mine = <T extends { groupId: number }>(calls?: readonly T[]): T[] => (calls ?? []).filter((c) => c.groupId === groupId);
      const opens = mine(out.entrance).some((e) => e.act === ACT);
      if (opens) begin();
      // (his people are in with him; one the runner calls only later, as the floor has room, stands there already)
      for (const { act, ids } of mine(out.arrivals)) for (const a of stage.arrivals[act] ?? []) if (ids.includes(a.id)) arrive(a);
      for (const { ids } of mine(out.waves)) callWave(ids);
      for (const { ids } of mine(out.breakOff)) breakOff(ids);
      stepWaves(ctx);
      setPagodaLit(pagodaShouldLight());
    },
    stepEntrance(input, dt, tapSkip = false) {
      const { ended } = entrance.step(dt, input, tapSkip);
      return { still: entrance.active || ended, ended };
    },
    pose(v) {
      const l = leaving.get(v.id);
      if (l) v.presence = Math.min(v.presence ?? 1, clamp(1 - l.t / LEAVE_S, 0, 1));
      const c = shown?.cues.get(v.id);
      if (c && c.u > 0 && c.u < 1) Object.assign(v, { anim: c.anim, animTime: c.t, animProgress: 0, grounded: true });
    },
    onReset(id) {
      if (id === groupId) startOver();
    },
    rewind: startOver,
  };
}
