// THE BATTLE IN THE TEMPLE's GARDEN, THE GAME's SIDE. Owned by the captain. WHO and WHERE is the level's (world/journey/palace/gardenBattle.ts), WHEN is the
// runner's (mechanics/enemies/battle.ts, through battles.ts); here it is done: the reds of act 1 come down the walls, the Berserker's gate opens and he comes in
// over it with his company, the Ronin draws on the ice, his reds and whites come down the walls and his sorcerer warps in, the Sorceress floats down from the
// balcony and wisps rise at the lake's edge, whoever is left as a keeper falls goes, each keeper's fall gives the player hearts, and all of it is as before when
// the battle starts over. No Three.js, no DOM.
//
// HIS GATE's TWO LEAVES are taken out of the level before the Sim is built (`prepareGardenGate`), or they would stand in the static ground for good. While the
// gate is shut they are dynamic solids. THAT LIST HAS ANOTHER OWNER (GateController): whoever composes it anew has to ask `solids()` too.
//
// TIME STANDS STILL while he comes in (bossEntrance.ts): the caller does not step the sim, only he is updated here and his people are led to their places.
import type { Actor, CharacterView, EnemySpawn, Level, ProjectileLike, SimContext, Solid } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { clamp, copy3, dist3, lerp3, yawOf, type Vec3 } from '../core/math';
import type { Sim } from '../core/sim';
import { isNinja, squadFor, squadsOf, type NinjaActor } from '../mechanics/enemies';
import { warpPost, type BattleStep, type Member } from '../mechanics/enemies/battle';
import { WALL_WAVE, WallWave, chooseDescent, type DescentPoint } from '../mechanics/enemies/wallWave';
import { setStandsBy } from '../mechanics/shared/battle';
import { SORCERER } from '../mechanics/sorcerer';
import { GardenWisps, isWisp } from '../mechanics/wisp';
import { GARDEN_PEOPLE, gardenStage, type GardenArrival, type GardenStage } from '../world/journey/palace/gardenBattle';
import type { HeartBattles } from './battles';
import { BossEntrance, type BossEntranceSpec, type EntranceBeat } from './bossEntrance';

/** Hearts the player gets back as a keeper falls: the one place to tune it. */
export const KEEPER_HEAL_PIPS = 2;
/** s an entrance lasts at least. */
export const SHOT_S = 2.3;
/** A keeper's shot: the eye stands `ahead` m before the place he ends on, `up` over it, and looks at him `at` high. */
interface Shot { id: string; ahead: number; up: number; at: number; beat: EntranceBeat }
/** By act. */
const SHOTS: Readonly<Record<number, Shot>> = {
  // the Berserker: his landing shakes the picture
  2: { id: 'garden-berserker', ahead: 3.4, up: 0.72, at: 1.55, beat: { jolt: { at: 0.46, duration: 0.1, amount: 0.2 } } },
  // the Ronin: quiet, he only draws. The eye is over his bridge's handrail (0.7 m), so he is seen down to his sandals
  3: { id: 'garden-ronin', ahead: 3, up: 1.6, at: 1.15, beat: { jolt: null } },
  // the Sorceress: from low on the open ground up at her, who hangs 3 m over it, the pagoda behind her
  4: { id: 'garden-sorceress', ahead: 4.5, up: 0.75, at: 2.8, beat: { jolt: null } },
};
/** The last act the game can show. */
const LAST_ACT = 4;
/** The act in which the wisps rise. */
const WISPS_ACT = 4;
/** The part of the entrance in which his people walk to their places. */
const WALK = { from: 0.15, till: 0.75 } as const;
/** m/s from which one of them is drawn running. */
const RUNS_FROM = 3;
/** s in which one who breaks off fades away. */
export const LEAVE_S = 1.6;
/** s a white takes from a wall's top to the floor, and the landing speed (m/s) its puff is drawn for: a soft one. */
export const DROP_S = 1.8;
const DROP_IMPACT = 4;
/** Its way down, in shares of DROP_S: it is clear of the wall by `out`, and falls from `falls` on. */
const DROP = { out: 0.3, falls: 0.2 } as const;
/** s the smoke lasts in which act 3's sorcerer warps in. */
const WARP_S = 0.5;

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
  if (acts > LAST_ACT) throw new Error(`the garden's battle: the game can show ${LAST_ACT} acts, not ${acts}`);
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
  /** A practice start (&act=3): the keepers of the acts before this one fall as they are called, unseen and without a heart for it. No act
   *  beyond the battle's last. */
  opensAt?: number;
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
interface Shown { act: number; keeper: Member; secs: number; t: number; cues: Map<number, Cue> }
/** A white on its way down a wall; `t`: for how many s. */
interface Drop { man: Actor; from: Vec3; to: Vec3; t: number }

export function createGardenBattle(opts: GardenBattleOptions): GardenBattle {
  const { sim, battles } = opts, { stage, gateSolids } = opts.setup, { groupId } = stage;
  const battle = sim.level.battles?.find((b) => b.groupId === groupId);
  const entries = (battle?.acts ?? []).flatMap((_, i) => {
    const e = stage.entrances[i + 1];
    return e ? [{ ...e, act: i + 1 }] : [];
  });
  if (!battle || !entries.length) throw new Error('the garden\'s battle: its second act is not on this level');
  /** Whose fall gives hearts: the acts' keepers, never one of a company or a wave. */
  const keepers: readonly number[] = entries.map((e) => e.keeper);
  const opensAt = Math.min(opts.opensAt ?? 0, entries[entries.length - 1].act);
  const latecomers: ReadonlySet<number> = new Set([...(battle.waves ?? []).flatMap((w) => w.ids), ...(battle.acts ?? []).flatMap((a) => a.company ?? [])]);
  const entranceActors: ReadonlySet<number> = new Set(entries.flatMap((e) => [e.keeper, ...(stage.arrivals[e.act] ?? []).map((a) => a.id)]));
  const descents: DescentPoint[] = stage.descents.map((d) => ({ top: d.top, floor: d.foot, yaw: d.yaw }));

  /** Pairs that have been called and have no place on a wall yet. Once they stand there, each red is led by his own wave (wallWave.ts). */
  let choosing: { ids: readonly number[]; wave: WallWave }[] = [];
  /** The waves whose reds stand on a wall or were last seen coming down one: their places are taken. */
  let standing: WallWave[] = [];
  /** Whites that have been called and have no place on a wall yet, and those on their way down. */
  let whites: number[] = [];
  const drops = new Map<number, Drop>();
  /** The sorcerer who has been called and has not warped in yet. */
  let warping: number | null = null;
  /** Keepers who have been seen alive in this attempt, and those whose fall in it has been paid for. */
  const seenUp = new Set<number>();
  const paid = new Set<number>();
  /** Who has broken off, and for how many s. */
  const leaving = new Map<number, { man: Actor; t: number }>();
  /** Act 4's wisps (null: this level has no such act). `wispsDue`: her entrance is over, and they rise in the next step of the fight. */
  const wisps = (battle.acts?.length ?? 0) >= WISPS_ACT && stage.wisps.length
    ? new GardenWisps(sim.level, { groupId, spots: stage.wisps, members: battle.waves?.[WISPS_ACT - 1]?.ids ?? [], keeper: GARDEN_PEOPLE.sorceress })
    : null;
  let wispsDue = false;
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

  /** A pair is called: they stand up on a wall as soon as two places fit, and leap down in his view. WallWave takes reds: a white has its own way. */
  function callWave(called: readonly number[]): void {
    const white = (id: number): boolean => stage.classOf(id) === 'phantom', ids = called.filter((id) => !white(id));
    whites.push(...called.filter(white));
    if (!ids.length) return;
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
    standing.push(...choosing.filter(({ wave }) => wave.members.length).map(({ wave }) => wave));
    choosing = choosing.filter(({ wave }) => !wave.members.length);
  }

  // ---------------------------------------------------------------- the whites of acts 3 and 4
  /** Where it is after the share `u` of its way: over the edge first, then down before the wall's face. */
  function dropAt({ from, to }: Drop, u: number): Vec3 {
    const o = clamp(u / DROP.out, 0, 1), out = o * o * (3 - 2 * o), fall = clamp((u - DROP.falls) / (1 - DROP.falls), 0, 1) ** 2;
    return { x: from.x + (to.x - from.x) * out, y: from.y + (to.y - from.y) * fall, z: from.z + (to.z - from.z) * out };
  }
  /** One white stands up on a wall nobody is using, where he sees it, and drops. False: there is no such place now. */
  function dropIn(id: number, ctx: SimContext): boolean {
    if (!ctx.player?.alive()) return false;
    const taken = [...standing.flatMap((w) => w.members.filter((m) => m.phase === 'sign' || m.phase === 'coming').map((m) => m.point.top)), ...[...drops.values()].map((d) => d.from)];
    const point = chooseDescent(ctx, descents.filter((d) => taken.every((p) => dist3(p, d.top) >= WALL_WAVE.minSpacing)), 1)?.[0];
    if (!point) return false;
    // (it is made at the foot: that is its post, or it would go home into the wall)
    const man = bringIn({ id, kind: 'ninja', class: 'phantom', pos: copy3(point.floor), yaw: point.yaw, groupId });
    const drop: Drop = { man, from: copy3(point.top), to: copy3(point.floor), t: 0 };
    drops.set(id, drop);
    put(man, drop.from);
    // (in the air it stands by during its own step, as a red does in wallWave.ts: it begins nothing, and everybody else's blows find it)
    const own = man.update.bind(man);
    man.update = (c: SimContext): void => {
      if (drops.get(id) !== drop) return own(c);
      setStandsBy(c.physics, id, true);
      try {
        own(c);
      } finally {
        setStandsBy(c.physics, id, false);
      }
    };
    return true;
  }
  function stepDrops(ctx: SimContext): void {
    for (const [id, d] of drops) {
      if (!(d.man.hp() > 0)) {
        drops.delete(id); // (struck down in the air: it falls as any body does)
        continue;
      }
      const was = dropAt(d, d.t / DROP_S);
      d.t += ctx.dt;
      const landed = d.t >= DROP_S - 1e-9, p = landed ? copy3(d.to) : dropAt(d, d.t / DROP_S);
      put(d.man, p, landed ? undefined : { x: (p.x - was.x) / ctx.dt, y: (p.y - was.y) / ctx.dt, z: (p.z - was.z) / ctx.dt });
      // (told in every step: the runner's own hold counts from the ground's edge, which it passes high up)
      squadFor(ctx.physics, groupId).turn?.hold(id, ctx.time + WALL_WAVE.landingQuiet);
      if (!landed) continue;
      drops.delete(id);
      ctx.events.emit('land', { id, pos: copy3(p), impact: DROP_IMPACT });
    }
  }

  // ---------------------------------------------------------------- act 3's sorcerer
  /** He stands at his post in a puff of smoke. He is quiet for GARDEN.warpQuietSec from the runner's next step on, which finds him on the ground. */
  function warpIn(id: number, ctx: SimContext): void {
    const post = warpPost(ctx, stage.warps) ?? stage.warps[0], he = ctx.player;
    if (!post) throw new Error('the garden\'s battle: its sorcerer has no post to warp to');
    bringIn({ id, kind: 'ninja', class: stage.classOf(id), pos: copy3(post), yaw: he ? yawOf({ x: he.pos.x - post.x, y: 0, z: he.pos.z - post.z }) : 0, groupId });
    ctx.events.emit('teleport', { actorId: id, phase: 'vanish', from: { x: post.x, y: post.y + SORCERER.height, z: post.z }, to: copy3(post), duration: WARP_S });
  }

  /** Whoever has been called and is not down yet. Not while an entrance is on: they come once it is over. */
  function stepArrivals(ctx: SimContext): void {
    if (shown) return;
    stepWaves(ctx);
    stepDrops(ctx);
    whites = whites.filter((id) => !dropIn(id, ctx));
    if (warping === null) return;
    warpIn(warping, ctx);
    warping = null;
  }

  // ---------------------------------------------------------------- act 4's wisps
  /** Once per step of the fight. They ask what is in his picture, so it takes the step's own context: an entrance has none. (`step` ends them by itself as
   *  the Sorceress falls or he dies.) */
  function stepWisps(ctx: SimContext): void {
    if (!wisps) return;
    if (wispsDue) wisps.start(ctx);
    else wisps.step(ctx);
    wispsDue = false;
  }

  // ---------------------------------------------------------------- a keeper falls
  /** In the step he falls, once in an attempt, and only for a player who lives. (One who lies there from before is not seen alive: he pays nothing.) */
  function payForKeepers(ctx: SimContext): void {
    for (const id of keepers) {
      const him = inSim(id);
      if (him && him.hp() > 0) seenUp.add(id);
      if (!him || him.hp() > 0 || !seenUp.has(id) || paid.has(id)) continue;
      paid.add(id);
      const he = sim.player as (Actor & { heal?(pips: number): number }) | null;
      const amount = he?.alive() ? (he.heal?.(KEEPER_HEAL_PIPS) ?? 0) : 0;
      if (amount > 0) ctx.events.emit('heal', { amount, source: 'boss' });
    }
  }
  /** (a practice start) His act is passed over: he falls where he stands, and the runner goes on to the next. False: he would not. */
  function passOver(act: number, id: number, ctx: SimContext): boolean {
    const him = inSim(id);
    if (!him) return false;
    him.receiveHit({ attackerId: 0, kind: 'hazard', damage: him.maxHp() * 100, knockback: { x: 0, y: 0, z: 0 }, pos: copy3(him.pos), heavy: false }, ctx);
    if (him.hp() > 0) return false;
    paid.add(id);
    if (act === stage.gate.act) setGateOpen(true);
    return true;
  }

  /** They fight no more (the runner holds them back from now on): each fades where he stands. */
  function breakOff(ids: readonly number[]): void {
    choosing = choosing.filter((c) => !c.ids.some((id) => ids.includes(id)));
    whites = whites.filter((id) => !ids.includes(id));
    if (warping !== null && ids.includes(warping)) warping = null;
    for (const id of ids) drops.delete(id);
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
  /** Nothing of an enemy's stays in the air, whoever let it go, or it would fly on at him as time runs again. Silently, and cut first: its owner may still
   *  hold it. (What sticks in a wall is harmless and stays, and so do the player's own.) */
  function dropEnemyShots(): void {
    sim.projectiles = sim.projectiles.filter((p: ProjectileLike & { cut?(): void }) => {
      const { owner, stuck } = p.view();
      if (owner !== 'enemy' || stuck) return true;
      p.cut?.();
      return false;
    });
  }
  /** The fight of this act begins: its entrance is over, or there was none. */
  function fightOpens(act: number): void {
    if (act === WISPS_ACT) wispsDue = true;
  }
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
        const { act, cues, keeper } = shown;
        shown = null;
        settle(cues);
        battles.releaseEntrance(context(), groupId);
        fightOpens(act);
        for (const id of [keeper.id, ...cues.keys()]) opts.placed?.(id);
      },
    },
  });

  /** The runner has opened an act with a keeper: he comes in, and those of his company who come with him. In act 2 that is through his gate, which opens. */
  function begin({ act, keeper: id, from, to, yaw }: (typeof entries)[number]): void {
    const shot = SHOTS[act], company = stage.arrivals[act] ?? [];
    if (act === stage.gate.act) setGateOpen(true);
    const walk = (WALK.till - WALK.from) * SHOT_S;
    const cues = new Map(company.map((a): [number, Cue] => {
      const man = arrive(a), start = copy3(man.pos);
      return [a.id, { man, from: start, to: copy3(a.to), anim: dist3(start, a.to) / walk > RUNS_FROM ? 'run' : 'walk', u: 0, t: 0 }];
    }));
    const keeper = inSim(id) as Member | undefined, ctx = context();
    battles.holdEntrance(ctx, groupId); // (after they are in: it holds whoever is there)
    dropEnemyShots();
    const secs = keeper?.enter?.(ctx, copy3(from), copy3(to)) ?? 0;
    if (!keeper || !(secs > 0)) {
      // (he cannot come in: no shot, and the fight goes on)
      settle(cues);
      battles.releaseEntrance(context(), groupId);
      fightOpens(act);
      return;
    }
    opts.placed?.(id);
    shown = { act, keeper, secs, t: 0, cues };
    const spec: BossEntranceSpec = {
      id: shot.id,
      keeperId: id,
      camPos: { x: to.x + Math.sin(yaw) * shot.ahead, y: to.y + shot.up, z: to.z + Math.cos(yaw) * shot.ahead },
      lookAt: { x: to.x, y: to.y + shot.at, z: to.z },
      duration: Math.max(SHOT_S, secs),
    };
    entrance.trigger(spec, shot.beat);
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
    standing = [];
    whites = [];
    drops.clear();
    warping = null;
    leaving.clear();
    seenUp.clear();
    paid.clear();
    wispsDue = false;
    wisps?.reset(context()); // (it ends them first)
    remove(new Set(sim.actors.filter((a) => a.faction === 'enemy' && (latecomers.has(a.id) || (isWisp(a) && a.groupId === groupId)))));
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
      payForKeepers(ctx);
      const mine = <T extends { groupId: number }>(calls?: readonly T[]): T[] => (calls ?? []).filter((c) => c.groupId === groupId);
      for (const { act } of mine(out.entrance)) {
        const entry = entries.find((e) => e.act === act);
        if (entry && !(act < opensAt && passOver(act, entry.keeper, ctx))) begin(entry);
      }
      // (his people are in with him; one the runner calls only later, as the floor has room, stands there already. Of an act passed over nobody comes)
      for (const { act, ids, caster } of mine(out.arrivals)) {
        if (act < opensAt) continue;
        for (const a of stage.arrivals[act] ?? []) if (ids.includes(a.id)) arrive(a);
        if (caster !== undefined) warping = caster;
      }
      for (const { wave, ids } of mine(out.waves)) if (wave >= opensAt) callWave(ids);
      for (const { ids } of mine(out.breakOff)) {
        breakOff(ids);
        wisps?.leaves(ids);
      }
      stepArrivals(ctx);
      stepWisps(ctx);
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
      const d = drops.get(v.id);
      if (d && d.man.hp() > 0) Object.assign(v, { anim: 'fall', animTime: d.t, animProgress: 0, grounded: false });
    },
    onReset(id) {
      if (id === groupId) startOver();
    },
    rewind: startOver,
  };
}
