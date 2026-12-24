// THE GARDEN's BATTLE IN FOUR SEASONS, THE GAME's SIDE (Palace Garrison bb5f9539). WHO, FROM WHERE and TO WHERE is the level's (world/journey/palace/gardenGroups.ts: `groupStage`), WHEN is
// the runner's (mechanics/enemies/battle.ts, through battles.ts); here it is done: a season's door opens, its keeper comes in while time stands still, his people stand at their posts or run
// out, spring's crowd comes back once out of its door, whites and reds come down the walls, and each season won is told to the save. No Three.js, no DOM.
// (`gardenBattle.ts` is the battle in its first order. It stays as it is beside this one, and what both need is written here again: nothing of it but three numbers is exported.)
//
// THE FOUR DOORS' LEAVES leave the level before the Sim is built (`prepareGardenGroupDoors`), or they would stand in the static ground for good. A shut door's are dynamic solids. THAT LIST
// HAS ANOTHER OWNER (GateController): whoever composes it anew has to ask `solids()` too.
//
// A SEASON WON STAYS WON: its door stands open, nobody of it comes again, and the next attempt opens with the one after it, also after a death or a load.
import type { Actor, EnemySpawn, Level, ProjectileLike, SimContext, Solid } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { box3, clamp, copy3, dist3, lerp3, yawOf, type Box3, type Vec3 } from '../core/math';
import type { Sim } from '../core/sim';
import { isNinja, squadFor, squadsOf, type NinjaActor } from '../mechanics/enemies';
import { warpPost, type Member } from '../mechanics/enemies/battle';
import { WALL_WAVE, WallWave, chooseDescent, type DescentPoint } from '../mechanics/enemies/wallWave';
import { setStandsBy } from '../mechanics/shared/battle';
import { SORCERER } from '../mechanics/sorcerer';
import { GardenWisps, isWisp } from '../mechanics/wisp';
import { GARDEN_COMPANY, groupStage, type GardenCome, type GardenGroups } from '../world/journey/palace/gardenGroups';
import { GARDEN_PLAN } from '../world/journey/palace/gardenPlan';
import { palaceLift } from '../world/journey/palace/graph';
import type { HeartBattles } from './battles';
import { BossEntrance, type BossEntranceSpec, type EntranceBeat } from './bossEntrance';
import { DROP_S, KEEPER_HEAL_PIPS, LEAVE_S, SHOT_S, type GardenBattle } from './gardenBattle';
import { openingFromPlan } from './gardenOpening';

export type Season = 1 | 2 | 3 | 4;
/** 'waiting' and 'closing' are shut for everybody: only the picture differs. */
export type DoorState = boolean | 'waiting' | 'closing';
const SEASONS: readonly Season[] = [1, 2, 3, 4];

/** The first keeper's shot: the eye stands `ahead` m before the place he ends on, `up` over it, and looks at him `at` high. */
interface Shot { id: string; ahead: number; up: number; at: number; beat: EntranceBeat }
const SHOTS: Readonly<Record<Season, Shot>> = {
  // the Berserker: his landing shakes the picture
  1: { id: 'garden-berserker', ahead: 3.4, up: 0.72, at: 1.55, beat: { jolt: { at: 0.46, duration: 0.1, amount: 0.2 } } },
  2: { id: 'garden-samurai', ahead: 4, up: 0.8, at: 1.5, beat: { jolt: null } },
  // the Sorceress: from low on the open ground up at her, who hangs 3 m over it
  3: { id: 'garden-sorceress', ahead: 4.5, up: 0.75, at: 2.8, beat: { jolt: null } },
  4: { id: 'garden-ronin', ahead: 3, up: 1.6, at: 1.15, beat: { jolt: null } },
};
/** The season in which the wisps rise. */
const WISPS_ACT = 3;
/** One who is led to his post: m/s, and the most s it takes him. (The runner keeps a place for him for 10 s.) */
const LEAD = { speed: 4.5, most: 8 } as const;
/** m/s from which he is drawn running. */
const RUNS_FROM = 3;
/** A post higher than this over the way to it is leapt up to, from so many m before it, over an arc so high. */
const LEAP = { over: 1.5, from: 5, arc: 2 } as const;
/** m round a door's leaves and the room behind them in which nobody may be as it shuts for a sign, and s of the sign that must be left for it to be worth it. */
const DOOR_CLEAR = 1.5;
const SIGN_LEAST_S = 1;
/** A white's landing speed (m/s) its puff is drawn for, and its way down in shares of DROP_S: clear of the wall by `out`, falling from `falls` on. */
const DROP_IMPACT = 4;
const DROP = { out: 0.3, falls: 0.2 } as const;
/** s the smoke lasts in which summer's sorcerer warps in. */
const WARP_S = 0.5;

export interface GardenGroupsSetup {
  stage: GardenGroups;
  /** the four doors' shut leaves, as the level had them */
  doorSolids: Record<Season, Solid[]>;
  /** Spring's niche shutter solid (taken out of level.solids before Sim, down once the Berserker is out and player is clear). */
  shutterSolids: Solid[];
}

/** AFTER `placeGardenGroups(level)` and BEFORE `new HeartBattles` and `new Sim(level)`: takes the leaves of all four doors (and Spring's niche shutter) out of the level. Null: it has no such garden, and nothing is touched. */
export function prepareGardenGroupDoors(level: Level): GardenGroupsSetup | null {
  const stage = groupStage(level); // (once, and first: it reads the leaves)
  if (!stage) return null;
  const leaves = (g: Season): Solid[] => level.solids.filter((s) => s.tag === stage.doors[g].tag);
  const doorSolids: Record<Season, Solid[]> = { 1: leaves(1), 2: leaves(2), 3: leaves(3), 4: leaves(4) };
  const shutterTag = stage.doors[1].shutter?.tag;
  const shutterSolids = shutterTag ? level.solids.filter((s) => s.tag === shutterTag) : [];
  const all = new Set([...SEASONS.flatMap((g) => doorSolids[g]), ...shutterSolids]);
  level.solids = level.solids.filter((s) => !all.has(s));
  // THE FOOT OF THE STEPS BEGINS IT TOO: the Shogun's scene chains into spring, and after a death the same place opens it again (gardenOpening.ts), but the level's mark begins some metres farther in
  const battle = level.battles?.find((b) => b.groupId === stage.groupId);
  if (battle?.starts) {
    const { min: a, max: b } = battle.starts, { min: c, max: d } = openingFromPlan(level).trigger;
    battle.starts = box3(Math.min(a.x, c.x), Math.min(a.y, c.y), Math.min(a.z, c.z), Math.max(b.x, d.x), Math.max(b.y, d.y), Math.max(b.z, d.z));
  }
  return { stage, doorSolids, shutterSolids };
}

export interface GardenGroupsOptions {
  sim: Sim;
  setup: GardenGroupsSetup;
  battles: Pick<HeartBattles, 'held' | 'holdEntrance' | 'releaseEntrance' | 'setClearedActs'>;
  /** Spawn these exactly as at a load, into the sim at once. */
  spawn(spawns: EnemySpawn[]): void;
  /** This one stands somewhere else at once (drawn there, not sliding there). */
  placed?(id: number): void;
  /** What the picture shows of a door; also told once at the start for each that stands open then. */
  onDoorChange?(group: Season, state: DoorState): void;
  /** Spring's niche shutter: `true` open, `'closing'` 0.5 s drop once clear, `false` seated shut. */
  onShutterChange?(state: boolean | 'closing'): void;
  /** The pagoda's lights: out once all of autumn's archers on its balcony have fallen. */
  onPagodaLit?(lit: boolean): void;
  /** Seasons won before (RunSave.gardenSeasons). */
  wonSeasons?: number;
  /** One more is won, and he is healed: the save is due. */
  onSeasonWon?(wonSeasons: Season): void;
  /** Entrances he has watched already (RunSave.seenEntrances). */
  seen?: Iterable<string>;
  reducedMotion?: boolean;
}

export interface GardenGroupsBattle extends GardenBattle {
  readonly wonSeasons: number;
  readonly shutterDown: boolean;
  doorState(group: Season): DoorState;
  /** After a death has put the level's people back (worldReset.ts does so AFTER `rewind`): the keepers of the seasons he has won go again. */
  settle(): void;
}

/** One on his way to his post, over `path`; the last leg is an arc where `leaps`. `wait`: s before he sets out, `secs`: how long he takes, `t`: s since he was called, `len`: m of it. */
interface Lead { man: Actor; path: Vec3[]; leaps: boolean; len: number; wait: number; secs: number; t: number; hp: number }
/** The entrance under way. `wait`: s until his door is open, `secs`: how long his own part takes, `t`: how much of it has run. */
interface Shown { act: Season; keeper: Member; wait: number; secs: number; t: number }
/** A white on its way down a wall; `t`: for how many s. */
interface Drop { man: Actor; from: Vec3; to: Vec3; t: number }
/** A door that says somebody is about to come out of it. */
interface Sign { act: Season; left: number; shut: boolean }

export function createGardenGroupsBattle(opts: GardenGroupsOptions): GardenGroupsBattle {
  const { sim, battles } = opts, { stage, doorSolids, shutterSolids } = opts.setup, { groupId } = stage;
  const battle = sim.level.battles?.find((b) => b.groupId === groupId);
  if (!battle?.acts || battle.acts.length !== SEASONS.length) throw new Error("the garden's groups: their battle is not on this level (placeGardenGroups comes first)");
  const acts = battle.acts;
  /** The mains of each season, whose fall gives hearts. */
  const mainsOf = (act: Season): readonly number[] => acts[act - 1].mains ?? stage.entrances[act].map((e) => e.id);
  /** Everybody who comes with a season but not by a wall, a spell or out of a grave. */
  const comers = (act: Season): GardenCome[] => [...stage.arrivals[act], ...stage.entrances[act].slice(1)];
  const back = SEASONS.flatMap((g) => (stage.returns[g] ?? []).map((c) => ({ act: g, c })));
  const keepers: readonly number[] = SEASONS.map((g) => stage.entrances[g][0].id);
  const latecomers: ReadonlySet<number> = new Set([...(battle.waves ?? []).flatMap((w) => w.ids), ...acts.flatMap((a) => a.company ?? []), ...back.map(({ c }) => c.id)].filter((id) => !keepers.includes(id)));
  const entranceActors: ReadonlySet<number> = new Set(SEASONS.flatMap((g) => [...stage.entrances[g], ...stage.arrivals[g]].map((c) => c.id)));
  const lampIds: readonly number[] = GARDEN_COMPANY[3].posted;
  const descents = (act: Season): DescentPoint[] => stage.descents[act].map((d) => ({ top: d.top, floor: d.foot, yaw: d.yaw }));

  let wonSeasons = clamp(Math.floor(opts.wonSeasons ?? 0), 0, SEASONS.length);
  const doors: Record<Season, DoorState> = { 1: false, 2: false, 3: false, 4: false };
  let signs: Sign[] = [];
  const leads = new Map<number, Lead>();
  /** Reds that have been called and have no place on a wall yet. Once they stand there, each is led by his own wave (wallWave.ts). */
  let choosing: { ids: readonly number[]; wave: WallWave }[] = [];
  let standing: WallWave[] = [];
  /** Whites that have been called and have no place on a wall yet, and those on their way down. */
  let whites: { id: number; act: Season }[] = [];
  const drops = new Map<number, Drop>();
  /** The sorcerer who has been called and has not warped in yet. */
  let warping: number | null = null;
  /** Mains who have been seen alive in this attempt, those who have fallen in it, and those whose fall has been looked at. */
  const seenUp = new Set<number>(), fallen = new Set<number>(), paid = new Set<number>();
  /** Who has broken off, running back toward their season's door before fading out. */
  const leaving = new Map<number, { man: Actor; to: Vec3; t: number; fade: number }>();
  const LEAVE_RUN_SPEED = 6.5;
  const LEAVE_FADE_S = 0.5;
  /** Autumn's wisps, made as autumn opens. `wispsDue`: its entrance is over, and they rise in the next step of the fight. */
  let wisps: GardenWisps | null = null;
  let wispsDue = false;
  let shown: Shown | null = null;
  let lit = true, lampsCame = false;

  const won = (): boolean => battles.held.won.has(groupId);
  const isWon = (g: Season): boolean => g <= wonSeasons || won();
  /** (made anew: whoever starts a battle over replaces the sim's list of actors within the step) */
  const context = (dt = FIXED_DT): SimContext => sim.context(emptyInput(), dt);
  const inSim = (id: number): Actor | undefined => sim.actors.find((a) => a.id === id && a.faction === 'enemy');
  const asSeason = (act: number): Season => {
    const g = SEASONS.find((s) => s === act);
    if (!g) throw new Error(`the garden's groups: there is no season ${act}`);
    return g;
  };
  const put = (man: Actor, p: Vec3, vel: Vec3 = { x: 0, y: 0, z: 0 }): void => {
    Object.assign(man.pos, p);
    Object.assign(man.vel, vel);
  };

  // ---------------------------------------------------------------- the doors & Spring's niche shutter
  const SHUTTER_DROP_S = 0.5;
  /** s into Spring's entrance when the shutter is allowed to start its 0.5 s drop (subject to niche clearance). */
  const SHUTTER_CUE_S = 0.6;
  const shutterSpec = stage.doors[1].shutter;
  let shutterWanted = wonSeasons >= 1;
  let shutterState: boolean | 'closing' = wonSeasons >= 1 ? false : true;
  let shutterDown = shutterSolids.length > 0 && wonSeasons >= 1;
  let shutterDropLeft = 0;
  const boxesOverlap = (a: Box3, b: Box3): boolean =>
    a.min.x < b.max.x && a.max.x > b.min.x && a.min.y < b.max.y && a.max.y > b.min.y && a.min.z < b.max.z && a.max.z > b.min.z;
  function nicheOccupied(): boolean {
    if (!shutterSpec) return false;
    const hit = (b: Box3): boolean => boxesOverlap(b, shutterSpec.room) || shutterSpec.leaves.some((l) => boxesOverlap(b, l));
    if (sim.player && hit(sim.player.bounds())) return true;
    const berserker = inSim(stage.entrances[1][0]?.id ?? -1);
    if (berserker && berserker.hp() > 0 && hit(berserker.bounds())) return true;
    return false;
  }
  function setShutter(next: boolean | 'closing', seatSolid: boolean): void {
    const solidChanged = shutterDown !== seatSolid;
    const stateChanged = shutterState !== next;
    shutterDown = seatSolid;
    shutterState = next;
    if (solidChanged) composeSolids();
    if (stateChanged) opts.onShutterChange?.(next);
  }
  function stepShutter(dt: number): void {
    if (!shutterSolids.length) return;
    if (!shutterWanted) {
      shutterDropLeft = 0;
      setShutter(true, false);
      return;
    }
    if (shutterDown) return;
    if (nicheOccupied()) {
      shutterDropLeft = 0;
      setShutter(true, false);
      return;
    }
    if (shutterState === true) {
      shutterDropLeft = SHUTTER_DROP_S;
      setShutter('closing', false);
      return;
    }
    if (shutterState === 'closing') {
      shutterDropLeft -= dt;
      if (shutterDropLeft <= 1e-9) {
        shutterDropLeft = 0;
        setShutter(false, true);
      }
    }
  }
  const solids = (): Solid[] => [
    ...SEASONS.flatMap((g) => (doors[g] === true ? [] : doorSolids[g])),
    ...(shutterDown ? shutterSolids : []),
  ];
  function composeSolids(): void {
    const mine = new Set([...SEASONS.flatMap((g) => doorSolids[g]), ...shutterSolids]);
    sim.physics.setDynamicSolids([...sim.physics.dynamicSolids().filter((s) => !mine.has(s)), ...solids()]);
  }
  function setDoor(g: Season, state: DoorState): void {
    if (doors[g] === state) return;
    doors[g] = state;
    composeSolids();
    opts.onDoorChange?.(g, state);
  }
  /** Is nobody in the doorway or in the room behind it? */
  function doorClear(g: Season): boolean {
    const { leaves, inside } = stage.doors[g], xs = [inside.x, ...leaves.flatMap((b) => [b.min.x, b.max.x])], zs = [inside.z, ...leaves.flatMap((b) => [b.min.z, b.max.z])], top = Math.max(...leaves.map((b) => b.max.y));
    const x0 = Math.min(...xs) - DOOR_CLEAR, x1 = Math.max(...xs) + DOOR_CLEAR, z0 = Math.min(...zs) - DOOR_CLEAR, z1 = Math.max(...zs) + DOOR_CLEAR;
    return !sim.actors.some((a) => a.hp() > 0 && a.pos.y < top && a.pos.x > x0 && a.pos.x < x1 && a.pos.z > z0 && a.pos.z < z1);
  }
  /** THE SIGN BEFORE THE REFILL: the open door is shut again and rattles until they come. Not on anybody who stands in it: then it stays open, and they come out all the same. */
  function stepSigns(dt: number): void {
    for (const s of signs) {
      if (!s.shut && s.left >= SIGN_LEAST_S && doors[s.act] === true && doorClear(s.act)) {
        s.shut = true;
        setDoor(s.act, 'waiting');
      }
      s.left -= dt;
      if (s.left <= 1e-9 && s.shut) setDoor(s.act, true);
    }
    signs = signs.filter((s) => s.left > 1e-9);
  }
  /** Its people come now, or it is over. True: the door had been shut for it. */
  function endSigns(act: Season): boolean {
    const mine = signs.filter((s) => s.act === act), shut = mine.some((s) => s.shut);
    signs = signs.filter((s) => s.act !== act);
    if (shut) setDoor(act, true);
    return shut;
  }

  // ---------------------------------------------------------------- the pagoda's lamps
  function stepLamps(): void {
    const up = lampIds.some((id) => (inSim(id)?.hp() ?? 0) > 0);
    lampsCame ||= up;
    const next = !isWon(3) && (up || !lampsCame);
    if (lit === next) return;
    lit = next;
    opts.onPagodaLit?.(next);
  }

  // ---------------------------------------------------------------- who comes and goes
  function bringIn(spawn: EnemySpawn): Actor {
    opts.spawn([spawn]);
    const man = inSim(spawn.id);
    if (!man) throw new Error(`the garden's groups: nobody came in as ${spawn.id}`);
    opts.placed?.(spawn.id);
    return man;
  }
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
  /** While `led()`, he stands by in his own step (as a red does in wallWave.ts): he begins nothing, and everybody else's blows find him. */
  function standsByWhile(man: Actor, led: () => boolean): void {
    const own = man.update.bind(man);
    man.update = (c: SimContext): void => {
      if (!led()) return own(c);
      setStandsBy(c.physics, man.id, true);
      try {
        own(c);
      } finally {
        setStandsBy(c.physics, man.id, false);
      }
    };
  }

  /** He comes in as the level says: at his post at once, or led there from behind his door. `wait`: s until he sets out. */
  function comeIn(c: GardenCome, wait: number): void {
    if (inSim(c.id)) return;
    // (he is made at his post: he goes home to where he was made)
    const man = bringIn({ id: c.id, kind: 'ninja', class: c.class, pos: copy3(c.to), yaw: c.yaw, groupId, ...(c.fodder ? { fodder: true } : {}), ...(c.class === 'archer' ? { patrol: [copy3(c.to)] } : {}) });
    // (an archer's post is where she first lands, unless it is named: without this it would be the room behind the door)
    if (dist3(c.from, c.to) < 0.05) return;
    const path = [copy3(c.from), ...(c.by ?? []).map(copy3)], last = path[path.length - 1], way = Math.hypot(c.to.x - last.x, c.to.z - last.z);
    const leaps = !!c.leap || c.to.y - last.y > LEAP.over;
    if (leaps && way > LEAP.from) {
      const p = lerp3(last, c.to, 1 - LEAP.from / way);
      path.push({ x: p.x, y: sim.physics.groundHeight(p.x, p.z, last.y + 0.6).y, z: p.z });
    }
    path.push(copy3(c.to));
    const len = path.reduce((s, p, i) => (i ? s + dist3(path[i - 1], p) : 0), 0), secs = Math.max(0.2, Math.min(len / LEAD.speed, LEAD.most));
    const lead: Lead = { man, path, leaps, len, wait, secs, t: 0, hp: man.hp() };
    leads.set(c.id, lead);
    put(man, c.from);
    standsByWhile(man, () => leads.get(c.id) === lead);
  }
  const share = (l: Lead): number => clamp((l.t - l.wait) / l.secs, 0, 1);
  /** Where he is after the share `u` of his way, and is he in his leap? */
  function wayAt({ path, leaps }: Lead, u: number): { pos: Vec3; leaping: boolean } {
    const legs = path.slice(1).map((p, i) => dist3(path[i], p));
    let left = u * legs.reduce((a, b) => a + b, 0);
    for (let i = 0; i < legs.length; i++) {
      const last = i === legs.length - 1;
      if (left > legs[i] && !last) {
        left -= legs[i];
        continue;
      }
      const v = legs[i] > 1e-6 ? clamp(left / legs[i], 0, 1) : 1, pos = lerp3(path[i], path[i + 1], v), leaping = leaps && last && v < 1;
      if (leaping) pos.y += 4 * LEAP.arc * v * (1 - v);
      return { pos, leaping };
    }
    return { pos: copy3(path[path.length - 1]), leaping: false };
  }
  /** `ctx`: the fight's step; without one an entrance plays, and nobody can touch him. */
  function stepLeads(dt: number, ctx?: SimContext): void {
    for (const [id, l] of leads) {
      if (!(l.man.hp() >= l.hp)) {
        leads.delete(id); // (struck on his way: he goes on by himself, or falls)
        continue;
      }
      l.t += dt;
      const u = share(l), { pos } = wayAt(l, u), was = l.man.pos;
      put(l.man, pos, u > 0 && u < 1 ? { x: (pos.x - was.x) / dt, y: (pos.y - was.y) / dt, z: (pos.z - was.z) / dt } : undefined);
      if (ctx) squadFor(ctx.physics, groupId).turn?.hold(id, ctx.time + WALL_WAVE.landingQuiet);
      if (u >= 1) leads.delete(id);
    }
  }
  /** Everybody who is led stands where his way ends. */
  function settleLeads(): void {
    for (const [id, l] of leads) {
      put(l.man, l.path[l.path.length - 1]);
      opts.placed?.(id);
    }
    leads.clear();
  }

  /** m between men coming side by side out of a hiding place (each hide has checked room for three abreast). */
  const HIDE_ABREAST_M = 1.2;

  /** The runner calls these of a season: each comes by the way the level has for him. `opening`: with its first keeper, as its door begins to open. */
  function arrive(act: Season, ids: readonly number[], caster: number | undefined, hideId: string | undefined, opening: boolean): void {
    const shut = hideId !== undefined && endSigns(act), opens = opening || shut ? stage.doors[act].opens : 0;
    const ret = hideId === undefined ? null : (stage.returns[act] ?? []);
    const fromHideIds = hideId === undefined ? [] : ids.filter((id) => id !== caster && stage.classOf(id) !== 'wisp' && !ret!.some((q) => q.id === id));
    let hideSlot = 0;
    for (const id of ids) {
      if (id === caster) {
        warping = id;
        continue;
      }
      if (stage.classOf(id) === 'wisp') {
        if (!inSim(id)) raise(act, id);
        continue;
      }
      const c = (hideId === undefined ? comers(act) : ret!).find((q) => q.id === id)
        ?? fromHide(id, hideId, hideSlot++, fromHideIds.length);
      if (!c) {
        if (hideId === undefined && stage.classOf(id) === 'phantom') {
          whites.push({ id, act });
          continue;
        }
        throw new Error(`the garden's groups: the level has no way in for ${id} in season ${act}`);
      }
      comeIn(c, opens + c.after);
    }
  }
  /** One the level has no place for in `returns`: out of his hiding place, spread side by side 1.2 m apart when several come together. */
  function fromHide(id: number, hideId: string | undefined, slot = 0, total = 1): GardenCome | undefined {
    const hide = stage.hides.find((h) => h.id === hideId), cls = stage.classOf(id);
    if (!hide || !cls) return undefined;
    const yaw = yawOf({ x: hide.exit.x - hide.at.x, y: 0, z: hide.exit.z - hide.at.z });
    const off = (slot - (total - 1) / 2) * HIDE_ABREAST_M;
    const rx = Math.cos(yaw) * off, rz = -Math.sin(yaw) * off;
    const from = { x: hide.at.x + rx, y: hide.at.y, z: hide.at.z + rz };
    const to = { x: hide.exit.x + rx, y: hide.exit.y, z: hide.exit.z + rz };
    return { id, class: cls, from, to, yaw, after: 0, fodder: true };
  }
  /** Winter's wraith: it waits in the ground and rises by itself, from the grave in his view. */
  function raise(act: Season, id: number): void {
    const at = stage.graves[0];
    if (!at) throw new Error("the garden's groups: its wraith has no grave");
    bringIn({ id, kind: 'ninja', class: 'wisp', pos: copy3(at), yaw: 0, groupId, patrol: stage.graves.map(copy3), ground: stage.grounds[act] });
  }

  /** A wave is called: its reds stand up on a wall as soon as places fit, and leap down in his view. WallWave takes reds: a white has its own way. */
  function callWave(act: Season, called: readonly number[]): void {
    const white = (id: number): boolean => stage.classOf(id) === 'phantom', ids = called.filter((id) => !white(id));
    whites.push(...called.filter(white).map((id) => ({ id, act })));
    if (!ids.length) return;
    // (the game's spawner puts him into the sim itself: see stepWaves)
    const make = (s: EnemySpawn): NinjaActor => {
      const red = bringIn({ ...s, class: stage.classOf(s.id) });
      if (!isNinja(red)) throw new Error(`the garden's groups: ${s.id} is no red, and only reds come down a wall`);
      return red;
    };
    choosing.push({ ids, wave: new WallWave({ groupId, ids, points: descents(act) }, make) });
  }
  function stepWaves(ctx: SimContext): void {
    if (!choosing.length) return;
    const own: SimContext = { ...ctx, actors: sim.actors, spawnActor: () => undefined }; // (he is in already)
    for (const { wave } of choosing) wave.step(own);
    standing.push(...choosing.filter(({ wave }) => wave.members.length).map(({ wave }) => wave));
    choosing = choosing.filter(({ wave }) => !wave.members.length);
  }

  /** Where a white is after the share `u` of its way: over the edge first, then down before the wall's face. */
  function dropAt({ from, to }: Drop, u: number): Vec3 {
    const o = clamp(u / DROP.out, 0, 1), out = o * o * (3 - 2 * o), fall = clamp((u - DROP.falls) / (1 - DROP.falls), 0, 1) ** 2;
    return { x: from.x + (to.x - from.x) * out, y: from.y + (to.y - from.y) * fall, z: from.z + (to.z - from.z) * out };
  }
  /** One white stands up on a wall nobody is using, where he sees it, and drops. False: there is no such place now. */
  function dropIn({ id, act }: { id: number; act: Season }, ctx: SimContext): boolean {
    if (!ctx.player?.alive()) return false;
    const taken = [...standing.flatMap((w) => w.members.filter((m) => m.phase === 'sign' || m.phase === 'coming').map((m) => m.point.top)), ...[...drops.values()].map((d) => d.from)];
    const point = chooseDescent(ctx, descents(act).filter((d) => taken.every((p) => dist3(p, d.top) >= WALL_WAVE.minSpacing)), 1)?.[0];
    if (!point) return false;
    // (it is made at the foot: that is its post, or it would go home into the wall)
    const man = bringIn({ id, kind: 'ninja', class: 'phantom', pos: copy3(point.floor), yaw: point.yaw, groupId });
    const drop: Drop = { man, from: copy3(point.top), to: copy3(point.floor), t: 0 };
    drops.set(id, drop);
    put(man, drop.from);
    standsByWhile(man, () => drops.get(id) === drop);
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

  /** Summer's sorcerer stands at his post in a puff of smoke. */
  function warpIn(id: number, ctx: SimContext): void {
    const post = warpPost(ctx, stage.warps) ?? stage.warps[0], he = ctx.player;
    if (!post) throw new Error("the garden's groups: their sorcerer has no post to warp to");
    bringIn({ id, kind: 'ninja', class: stage.classOf(id), pos: copy3(post), yaw: he ? yawOf({ x: he.pos.x - post.x, y: 0, z: he.pos.z - post.z }) : 0, groupId });
    ctx.events.emit('teleport', { actorId: id, phase: 'vanish', from: { x: post.x, y: post.y + SORCERER.height, z: post.z }, to: copy3(post), duration: WARP_S });
  }

  /** Whoever has been called and is not at his place yet. Not while an entrance is on: they come once it is over. */
  function stepArrivals(ctx: SimContext): void {
    if (shown) return;
    stepLeads(ctx.dt, ctx);
    stepWaves(ctx);
    stepDrops(ctx);
    whites = whites.filter((w) => !dropIn(w, ctx));
    if (warping === null) return;
    warpIn(warping, ctx);
    warping = null;
  }

  /** Once per step of the fight, with the step's own context: they ask what is in his picture. (`step` ends them by itself as the Sorceress falls or he dies.) */
  function stepWisps(ctx: SimContext): void {
    if (wispsDue) {
      const { door, wall } = GARDEN_COMPANY[WISPS_ACT];
      wisps ??= new GardenWisps(sim.level, { groupId, spots: stage.wisps, members: [...door, ...wall], keeper: stage.entrances[WISPS_ACT][0].id });
      wisps.start(ctx);
    } else wisps?.step(ctx);
    wispsDue = false;
  }

  // ---------------------------------------------------------------- hearts, and a season won
  function heal(pips: number, ctx: SimContext): void {
    const he = sim.player as (Actor & { heal?(pips: number): number }) | null;
    const amount = he?.alive() ? (he.heal?.(pips) ?? 0) : 0;
    if (amount > 0) ctx.events.emit('heal', { amount, source: 'boss' });
  }
  /** A main falls while another of his season still stands (or has yet to come): once in an attempt, and only for a player who lives. The last one's fall wins the season, which heals him wholly. */
  function payForMains(ctx: SimContext): void {
    for (const g of SEASONS) {
      const mains = mainsOf(g);
      for (const id of mains) {
        const him = inSim(id);
        if (him && him.hp() > 0) seenUp.add(id);
        else if (him && seenUp.has(id)) fallen.add(id);
      }
      for (const id of mains) {
        if (!fallen.has(id) || paid.has(id)) continue;
        paid.add(id);
        if (mains.some((q) => !fallen.has(q))) heal(KEEPER_HEAL_PIPS, ctx);
      }
    }
  }
  /** He is healed first, and then it is saved. */
  function winSeason(act: Season, ctx: SimContext): void {
    endSigns(act);
    if (sim.player) heal(sim.player.maxHp(), ctx);
    if (act <= wonSeasons) return;
    wonSeasons = act;
    battles.setClearedActs(groupId, wonSeasons);
    opts.onSeasonWon?.(act);
  }

  /** They fight no more (the runner holds them back from now on): each runs toward their season's door, then fades out once through (or after a fallback cap). */
  function breakOff(ids: readonly number[]): void {
    choosing = choosing.filter((c) => !c.ids.some((id) => ids.includes(id)));
    whites = whites.filter((w) => !ids.includes(w.id));
    if (warping !== null && ids.includes(warping)) warping = null;
    for (const id of ids) {
      drops.delete(id);
      leads.delete(id);
      const man = inSim(id);
      if (man && man.hp() > 0) {
        // Send survivors toward the nearest open season door's inside room (Spring's door for Spring)
        const act: Season = SEASONS.find((g) => doors[g] === true) ?? 1;
        leaving.set(id, { man, to: copy3(stage.doors[act].inside), t: 0, fade: 0 });
      }
    }
    wisps?.leaves(ids);
  }
  function stepLeaving(dt: number): void {
    const gone = new Set<Actor>();
    for (const [id, l] of leaving) {
      l.t += dt;
      const fell = !(l.man.hp() > 0); // (he was struck down on his way: his body stays, as anybody's)
      if (fell) {
        leaving.delete(id);
        continue;
      }
      const dx = l.to.x - l.man.pos.x, dz = l.to.z - l.man.pos.z, d = Math.hypot(dx, dz);
      if (d > 0.6 && l.fade === 0) {
        const step = Math.min(d, LEAVE_RUN_SPEED * dt);
        const nx = l.man.pos.x + (dx / d) * step, nz = l.man.pos.z + (dz / d) * step;
        const ny = sim.physics.groundHeight(nx, nz, l.man.pos.y + 1).y;
        put(l.man, { x: nx, y: ny, z: nz }, { x: (dx / d) * LEAVE_RUN_SPEED, y: 0, z: (dz / d) * LEAVE_RUN_SPEED });
      }
      if (d <= 1.2 || l.t >= LEAVE_S + 0.8) {
        l.fade += dt;
        if (l.fade >= LEAVE_FADE_S - 1e-9) {
          leaving.delete(id);
          gone.add(l.man);
        }
      }
    }
    remove(gone);
  }

  // ---------------------------------------------------------------- the entrance
  /** Nothing of an enemy's stays in the air, or it would fly on at him as time runs again. Silently, and cut first: its owner may still hold it. */
  function dropEnemyShots(): void {
    sim.projectiles = sim.projectiles.filter((p: ProjectileLike & { cut?(): void }) => {
      const { owner, stuck } = p.view();
      if (owner !== 'enemy' || stuck) return true;
      p.cut?.();
      return false;
    });
  }
  function fightOpens(act: Season): void {
    if (act === 1) {
      shutterWanted = true;
      stepShutter(0);
    }
    if (act === WISPS_ACT) wispsDue = true;
  }
  const entrance = new BossEntrance({
    seen: opts.seen,
    reducedMotion: opts.reducedMotion,
    hooks: {
      onStep: (spec, progress, dt) => {
        if (!shown) return; // (the Shogun's opening scene plays on this one too)
        if (shown.wait > 1e-9) shown.wait -= dt;
        else if (shown.t < shown.secs - 1e-9) {
          // (only as long as his own part: after it he would already fight. The clock moves on by next to nothing: he advances his pose only when it has moved since his last step)
          shown.t += dt;
          shown.keeper.update({ ...context(dt), time: sim.time + shown.t * 1e-6 });
        }
        stepLeads(dt);
        if (shown.act === 1) {
          if (progress * spec.duration >= SHUTTER_CUE_S - 1e-9) shutterWanted = true;
          stepShutter(dt);
        }
      },
      onSkip: () => {
        if (!shown) return;
        shown.keeper.skipEnter?.(context());
        settleLeads();
        if (shown.act === 1) {
          shutterWanted = true;
          if (!nicheOccupied()) {
            shutterDropLeft = 0;
            setShutter(false, shutterSolids.length > 0);
          }
        }
      },
      onEnd: () => {
        if (!shown) return;
        const { act, keeper } = shown;
        shown = null; // (who is still on his way walks on in the fight)
        battles.releaseEntrance(context(), groupId);
        fightOpens(act);
        opts.placed?.(keeper.id);
      },
    },
  });
  /** A season opens: its door too, its first keeper comes in, and `called`, whoever the runner lets in with him. */
  function begin(act: Season, called: readonly { ids: readonly number[]; caster?: number }[]): void {
    const { id, from, to, yaw } = stage.entrances[act][0], shot = SHOTS[act], keeper = inSim(id) as Member | undefined;
    setDoor(act, true);
    for (const { ids, caster } of called) arrive(act, ids, caster, undefined, true);
    const ctx = context();
    battles.holdEntrance(ctx, groupId); // (after they are in, for it holds whoever is there, and before he enters, for it calls everybody off)
    dropEnemyShots();
    const secs = keeper?.enter?.(ctx, copy3(from), copy3(to)) ?? 0;
    // Summer's two-shot entrance (door opening 0..0.8 s, knight climbing tower 0.8..2.5 s, return 2.5..3.0 s):
    // he stands at the foot during shot 1 and starts climbing right as shot 2 begins.
    const summerClimb = act === 2 ? GARDEN_PLAN.tower.climb : null;
    const up = summerClimb ? palaceLift(sim.level) : 0;
    const lifted = ([x, y, z]: readonly [number, number, number]): Vec3 => ({ x, y: y + up, z });
    const shots = summerClimb?.shots.map((s) => ({ until: s.until, camPos: s.camPos.map(lifted), lookAt: s.lookAt.map(lifted) }));
    // (the Samurai waits for shot 2 to begin; the Ronin waits for his door to open; the Berserker leaps from over his, the Sorceress floats from her balcony)
    const wait = shots ? shots[0].until : act === 4 ? stage.doors[act].opens : 0;
    const duration = summerClimb ? summerClimb.seconds : Math.max(SHOT_S, wait + secs);
    if (!keeper || !(secs > 0)) {
      // (he cannot come in: no shot, and the fight goes on)
      battles.releaseEntrance(context(), groupId);
      fightOpens(act);
      return;
    }
    opts.placed?.(id);
    for (const l of leads.values()) l.secs = Math.min(l.secs, Math.max(0.5, duration - l.wait - 0.1)); // (within the shot, if they can)
    shown = { act, keeper, wait, secs, t: 0 };
    const spec: BossEntranceSpec = {
      id: shot.id,
      keeperId: id,
      camPos: shots ? shots[0].camPos[0] : { x: to.x + Math.sin(yaw) * shot.ahead, y: to.y + shot.up, z: to.z + Math.cos(yaw) * shot.ahead },
      lookAt: shots ? shots[0].lookAt[0] : { x: to.x, y: to.y + shot.at, z: to.z },
      duration,
      ...(shots ? { shots } : {}),
    };
    entrance.trigger(spec, shot.beat);
    sim.events.emit('bossEntrance', spec);
  }
  /** Broken off, not ended: nobody is put anywhere, and one he has not seen to its end counts as not seen. */
  function cancelEntrance(): void {
    shown = null; // (its hooks have nothing left to do)
    const spec = entrance.current;
    if (!spec) return;
    const known = entrance.seen.has(spec.id);
    entrance.seen.add(spec.id); // (only a known one can be cut short)
    entrance.requestSkip();
    if (!known) entrance.seen.delete(spec.id);
  }

  /** The keepers of the seasons he has won are not there. (The runner expects none of them: setClearedActs.) */
  function settle(): void {
    const gone = new Set(SEASONS.filter(isWon).flatMap((g) => stage.entrances[g].map((e) => e.id)));
    remove(new Set(sim.actors.filter((a) => a.faction === 'enemy' && gone.has(a.id))));
  }
  function setDoors(): void {
    for (const g of SEASONS) setDoor(g, isWon(g));
    composeSolids(); // (also where nothing has changed: somebody else may have made the list anew)
  }
  /** As before the first season he has not won. */
  function startOver(): void {
    cancelEntrance();
    signs = [];
    leads.clear();
    choosing = [];
    standing = [];
    whites = [];
    drops.clear();
    warping = null;
    leaving.clear();
    seenUp.clear();
    fallen.clear();
    paid.clear();
    wispsDue = false;
    lampsCame = false;
    wisps?.reset(context()); // (it ends them first)
    remove(new Set(sim.actors.filter((a) => a.faction === 'enemy' && (latecomers.has(a.id) || (isWisp(a) && a.groupId === groupId)))));
    settle();
    battles.setClearedActs(groupId, wonSeasons);
    shutterWanted = wonSeasons >= 1;
    shutterDropLeft = 0;
    setShutter(shutterWanted ? false : true, shutterSolids.length > 0 && shutterWanted);
    setDoors();
    stepLamps();
  }

  battles.setClearedActs(groupId, wonSeasons);
  settle();
  if (shutterSolids.length) opts.onShutterChange?.(shutterState);
  setDoors();
  stepLamps();
  return {
    entrance,
    entranceActors,
    latecomers,
    solids,
    get gateOpen() {
      return doors[1] === true;
    },
    get shutterDown() {
      return shutterDown;
    },
    get pagodaLit() {
      return lit;
    },
    get wonSeasons() {
      return wonSeasons;
    },
    doorState: (g) => doors[g],
    settle,
    onStep(out, ctx) {
      stepLeaving(ctx.dt);
      payForMains(ctx);
      stepSigns(ctx.dt);
      const mine = <T extends { groupId: number }>(calls?: readonly T[]): T[] => (calls ?? []).filter((c) => c.groupId === groupId);
      for (const { act } of mine(out.actWon)) winSeason(asSeason(act), ctx);
      for (const { ids } of mine(out.breakOff)) breakOff(ids);
      const arrivals = mine(out.arrivals), opening = mine(out.entrance);
      for (const { act } of opening) begin(asSeason(act), arrivals.filter((a) => a.act === act && a.hideId === undefined));
      for (const { act, ids, caster, hideId } of arrivals) if (hideId !== undefined || !opening.some((e) => e.act === act)) arrive(asSeason(act), ids, caster, hideId, false);
      for (const { ids, forSec, sign } of mine(out.hideSigns)) {
        const of = back.find(({ c }) => ids.includes(c.id));
        if (of && sign === 'door') signs.push({ act: of.act, left: forSec, shut: false });
      }
      for (const { wave, ids } of mine(out.waves)) callWave(asSeason(wave), ids);
      stepArrivals(ctx);
      stepWisps(ctx);
      stepShutter(ctx.dt);
      stepLamps();
    },
    stepEntrance(input, dt, tapSkip = false) {
      const { ended } = entrance.step(dt, input, tapSkip);
      return { still: entrance.active || ended, ended };
    },
    pose(v) {
      const l = leaving.get(v.id);
      if (l) {
        if (l.fade > 0) v.presence = Math.min(v.presence ?? 1, clamp(1 - l.fade / LEAVE_FADE_S, 0, 1));
        const dx = l.to.x - l.man.pos.x, dz = l.to.z - l.man.pos.z;
        if (Math.hypot(dx, dz) > 0.6 && l.fade === 0) Object.assign(v, { anim: 'run', animTime: l.t, animProgress: 0, grounded: true, yaw: yawOf({ x: dx, y: 0, z: dz }) });
      }
      const c = leads.get(v.id), u = c ? share(c) : 0;
      if (c && c.man.hp() > 0 && u > 0 && u < 1) {
        const { pos, leaping } = wayAt(c, u), next = wayAt(c, Math.min(1, u + 0.02)).pos;
        Object.assign(v, { anim: leaping ? 'jump' : c.len / c.secs > RUNS_FROM ? 'run' : 'walk', animTime: c.t - c.wait, animProgress: 0, grounded: !leaping, yaw: yawOf({ x: next.x - pos.x, y: 0, z: next.z - pos.z }) });
      }
      const d = drops.get(v.id);
      if (d && d.man.hp() > 0) Object.assign(v, { anim: 'fall', animTime: d.t, animProgress: 0, grounded: false });
    },
    onReset(id) {
      if (id === groupId) startOver();
    },
    rewind: startOver,
  };
}
