// THE FIGHT AT THE CAMPFIRE (campfireFight.ts), FOUGHT: the finished journey on seed 1 with the clearing, its levelled ground and the fight (the three switches on for the
// build only), the real player, his kit and the game's side of the battle (game/battles.ts) in the page's order. Copied from denLive.test.ts, which exports nothing: its page,
// its two players and its counting, as far as they are needed here.
//  - What is a RULE is judged; what the lead only wants to know is written down. Every row prints one line, `CAMPFIRE LIVE …`; a row in which nothing could happen fails.
//  - "whole": he is given his health back before every step, so that a row about places does not end with his death. His MAXIMUM is left alone: the well's row reads it.
//  - 20 fights each by a DECENT and an ORDINARY player on the den's terms and seeds: decent answers 4 warnings of 5, 0.15 s before the blow; ordinary 1 of 2, 0 … 0.4 s
//    before it. Four hearts, three shurikens, no power. Every other enemy of the map is alive and in his place. Rows 2, 5, 6 and 7 read these same 40 fights.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Actor, type EnemySpawn, type GameEvents, type InputState, type Level, type SimContext } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { angleDiff, distXZ, yawOf, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { Heightfield } from '../../core/terrain';
import { HeartBattles } from '../../game/battles';
import { HeartTracker } from '../../game/hearts';
import { components } from '../../game/registry';
import { dropInFlightProjectiles, resumePlayer } from '../../game/resume';
import { fortGroups } from '../../game/runSave';
import { pointOf, resetWorld } from '../../game/worldReset';
import { BERSERKER } from '../../mechanics/berserker';
import { decentBot, hintFor, type BenchEvent } from '../../mechanics/combat/bench';
import { beforeBlow, fighterBot, GameEye, senseFor, type Notice } from '../../mechanics/combat/fighter';
import { forgetSquads, prepareNav, squadFor } from '../../mechanics/enemies';
import { BATTLE } from '../../mechanics/enemies/battle';
import { forgetWhites, isPhantom } from '../../mechanics/phantom';
import type { Player } from '../../mechanics/player';
import { battleProblems, onGround } from '../../mechanics/shared/battle';
import { deliverHit, makeHit, type MechanicsHitInfo } from '../../mechanics/shared/damage';
import { isBossActor, type EnemyActor } from '../../mechanics/shared/enemy';
import { chestOf } from '../../mechanics/shared/targeting';
import { PLAYER } from '../../mechanics/shared/tuning';
import type { SharedTurn } from '../../mechanics/shared/turn';
import { guardBreaker } from '../../mechanics/wanderer/bench';
import { buildJourney } from '../ascent/journey';
import { CAMPFIRE_GROUND_ON } from '../campfireGround';
import { CAMPFIRE, CAMPFIRE_ON, ringD } from './campfire';
import { CAMPFIRE_FIGHT, CAMPFIRE_FIGHT_ON } from './campfireFight';

const T = 3_600_000;
type P2 = readonly [number, number];
const G = CAMPFIRE_FIGHT.group, BERSERKER_ID = CAMPFIRE_FIGHT.berserker.id, WHITES: readonly number[] = CAMPFIRE_FIGHT.whites.map((w) => w.id), THREE: readonly number[] = [BERSERKER_ID, ...WHITES];
const POST = new Map<number, P2>([CAMPFIRE_FIGHT.berserker, ...CAMPFIRE_FIGHT.whites].map((q) => [q.id, q.at]));
const nameOf = (id: number) => (id === BERSERKER_ID ? 'berserker' : `white ${id}`);
const SWITCHES = [CAMPFIRE_ON, CAMPFIRE_GROUND_ON, CAMPFIRE_FIGHT_ON];
/** in the lane, 2 m and more short of the battle's ground (its mouth, (-44.4, -142.6), already lies on it) */
const LANE: P2 = [-44.6, -146.4];
/** the first place on the ring he makes for out of the lane: straight at the middle he would cut the lane's edge */
const ENTRY: P2 = [-45.2, -141];
/** on the ring, in the berserker's sight, the great tree not between them */
const INSIDE: P2 = [-46.2, -138.2];
/** 2.2 m from the well's middle, on its far side: from the berserker's post the well's body hides him */
const BY_WELL: P2 = [-45.9, -129.9];
/** where the King's fall puts him back (bossExits.ts, id 91), and the floor there */
const RETURN: P2 = [-42, -114.5], RETURN_FLOOR = 6;
/** s of a warning that are looked at */
const LOOK_S = 0.5;
/** m from the top of his head to his eyes */
const EYE_DROP = 0.1;

let BUILT: Level, land: Heightfield, WERE: boolean[];
const ground = () => BUILT.battles!.find((b) => b.groupId === G)!.ground!;
const wellAt = (): Vec3 => BUILT.battles!.find((b) => b.groupId === G)!.well!;
const on = (p: { x: number; z: number }): boolean => onGround(ground(), p.x, p.z);
const at = ([x, z]: P2, up = 0.02): Vec3 => ({ x, y: land.height(x, z) + up, z });
const isKing = (e: EnemySpawn) => e.boss === 'banditKing';
const kingSpawn = (): EnemySpawn => BUILT.spawns.enemies.find(isKing)!;

beforeAll(() => {
  WERE = SWITCHES.map((s) => s.on);
  for (const s of SWITCHES) s.on = true;
  try { BUILT = buildJourney(1); } finally { SWITCHES.forEach((s, i) => (s.on = WERE[i])); }
  land = new Heightfield(BUILT.terrain);
}, T);

/** One warning of theirs, and how much of its first half second is hidden from him. */
interface Warn {
  id: number; kind: string; t: number; who: EnemyActor;
  steps: number; fromEyes: number; fromCamera: number;
  /** what stood in his eyes' way, and where both were as it first did */
  by: string[]; where: string;
  hit: boolean; open: boolean;
}
/** … as a finished fight keeps it: without the actor, who would hold his whole page in memory, 40 of them */
type Told = Omit<Warn, 'who'>;
/** A white that has come up: how many of the three were down by then, and whether another white had come before it in this attempt. */
interface Rise { id: number; t: number; fallen: number; second: boolean }
interface PageOptions { who?: (e: EnemySpawn) => boolean; whole?: boolean }

/** One page of the game at the campfire. (The registry has one combat kit: a page is of use only until the next is made.) */
function page(start: Vec3, o: PageOptions = {}) {
  const enemies: EnemySpawn[] = structuredClone(BUILT.spawns.enemies.filter((e) => THREE.includes(e.id) || !!o.who?.(e)));
  const [cx, cz] = CAMPFIRE.ring.at;
  const L: Level = { ...BUILT, spawns: { ...BUILT.spawns, player: { ...start }, playerYaw: Math.atan2(cx - start.x, cz - start.z), enemies } };
  const sim = new Sim(L, { activation: true }), log: BenchEvent[] = [];
  sim.events.onAny((type, p) => void log.push({ type, p: p as unknown as Record<string, unknown>, time: sim.time }));
  const battles = new HeartBattles(L, null, { sim, spawn: (s) => components.spawnSome(sim, L, s) });
  const hearts = HeartTracker.of(PLAYER.hearts, null, () => 0, { wells: () => battles.hearts });
  const player = components.createPlayer(sim, L) as unknown as Player;
  components.setShurikenMax(3, false);
  components.spawnEnemies(sim, L);
  const spawns = L.spawns.enemies.map((e) => ({ ...e, pos: { ...e.pos } }));
  prepareNav(sim.physics);
  const eye = new GameEye(sim.physics, player, L.spawns.playerYaw), turns = new Set<SharedTurn>(), waited = new Map<number, boolean>();
  /** the whites that have come up in this attempt */
  const risen = new Set<number>();
  let last: InputState = scriptedInput([], [], [], L.spawns.playerYaw);
  /** (an unseen one between two portals is up: awake, not waiting) */
  const waits = (a: EnemyActor): boolean => isPhantom(a) && a.hp() > 0 && a.awareness() === 'unaware' && a.debug().seq === 'gone';
  const f = {
    sim, L, log, battles, player, eye,
    whole: !!o.whole,
    /** he is put back here after every step */
    hold: null as Vec3 | null,
    warns: [] as Warn[],
    /** steps on which two of them had a warning open */
    two: 0,
    /** the most that were up at once, and with the berserker alive the most whites; steps on which that was too many */
    mostUp: 0,
    mostWhites: 0,
    tooMany: 0,
    rises: [] as Rise[],
    /** attacks begun on him, while he stood on the ring, by somebody who is not of the battle */
    outsiders: [] as string[],
    lost: 0,
    /** hits that came with no warning of that enemy's in the 8 s before */
    unwarned: [] as string[],
    ctx: (): SimContext => sim.context(last, FIXED_DT),
    /** by his number: after a reset another actor has it */
    foe: (id: number): EnemyActor => sim.actors.filter((a) => a.id === id).pop() as EnemyActor,
    living: (): EnemyActor[] => THREE.map((id) => f.foe(id)).filter((a) => a && a.hp() > 0),
    waits,
    view: () => battles.list().find((b) => b.groupId === G)!,
    state: (): string => battles.list().find((b) => b.groupId === G)!.state,
    /** (a battle that starts over forgets its squad, and the turn with it: all of them are added up) */
    turnStats: () => {
      const all = { turns: 0, clashes: 0, overran: 0 };
      for (const { stats } of turns) for (const k of ['turns', 'clashes', 'overran'] as const) all[k] += stats[k];
      return all;
    },
    events: (type: string): BenchEvent[] => log.filter((e) => e.type === type),
    /** Turned to `to` as the bench's players turn (the camera rests over his shoulder). */
    look(to: Vec3, down: string[] = []): InputState {
      const from = chestOf(player), d = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z }, i = scriptedInput(down as never, [], [], yawOf(d));
      i.cameraPitch = Math.asin(Math.max(-1, Math.min(1, d.y / (Math.hypot(d.x, d.y, d.z) || 1))));
      return i;
    },
    step(input: InputState | null = null): InputState {
      if (f.whole && player.alive()) player.health.hp = player.health.max;
      const i = eye.see(input);
      i.fovY = (eye.cam.fov * Math.PI) / 180;
      i.aspect = 16 / 9;
      last = i;
      sim.step(i, FIXED_DT);
      battles.step(sim.context(i, FIXED_DT));
      if (f.hold && player.alive()) Object.assign(player.pos, f.hold);
      const turn = squadFor(sim.physics, G).turn;
      if (turn) turns.add(turn);
      if (f.living().filter((a) => a.view().telegraph !== undefined).length > 1) f.two++;
      f.countUp();
      for (const w of f.warns) if (w.open) f.seen(w);
      return i;
    },
    /** Row 2, step by step: who is up, and who has just come. */
    countUp(): void {
      const alive = f.living(), whites = alive.filter((a) => a.id !== BERSERKER_ID && !waits(a)), his = f.foe(BERSERKER_ID).hp() > 0, up = whites.length + (his ? 1 : 0);
      f.mostUp = Math.max(f.mostUp, up);
      if (his) f.mostWhites = Math.max(f.mostWhites, whites.length);
      if (up > 2 || (his && whites.length > 1)) f.tooMany++;
      for (const id of WHITES) {
        const a = f.foe(id), now = waits(a);
        // (they are to wait from the first step: one who does not has come up at once)
        if (a.hp() > 0 && !now && (waited.get(id) ?? true)) {
          f.rises.push({ id, t: sim.time, fallen: THREE.length - alive.length, second: [...risen].some((q) => q !== id) });
          risen.add(id);
        }
        waited.set(id, now);
      }
    },
    /** Row 6, one step of one warning: is there a clear line to the middle of the chest of the one who warns? */
    seen(w: Warn): void {
      if (w.steps >= Math.round(LOOK_S / FIXED_DT) || w.who.hp() <= 0 || w.who.view().telegraph === undefined) {
        w.open = false;
        return;
      }
      const { min, max } = player.bounds(), to = chestOf(w.who), hit = sim.physics.raycast({ x: (min.x + max.x) / 2, y: max.y - EYE_DROP, z: (min.z + max.z) / 2 }, to);
      w.steps++;
      if (sim.physics.raycast(eye.cam.position, to)) w.fromCamera++;
      if (!hit) return;
      w.fromEyes++;
      const s = hit.solid, mid = s && ringD((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2);
      const what = !s ? 'the ground' : mid! < 0.1 ? 'trunk (the great tree)' : (s.tag ?? s.material);
      if (!w.by.includes(what)) w.by.push(what);
      w.where ||= `he at (${player.pos.x.toFixed(1)}, ${player.pos.z.toFixed(1)}), the ${nameOf(w.id)} at (${w.who.pos.x.toFixed(1)}, ${w.who.pos.z.toFixed(1)})`;
    },
    /** `each` ends it by returning true. */
    run(secs: number, each: () => InputState | null | true = () => null): boolean {
      for (let k = 0; k < Math.round(secs * 60); k++) {
        const i = each();
        if (i === true) return true;
        f.step(i);
      }
      return false;
    },
    put(p: Vec3, face: Vec3 = at(CAMPFIRE.fire.at)): void {
      const yaw = Math.atan2(face.x - p.x, face.z - p.z);
      player.teleport(p, f.ctx(), yaw);
      eye.cam.snap(p, yaw);
    },
    hit: (id: number, extra: Partial<MechanicsHitInfo> = {}, damage = 10): ReturnType<typeof deliverHit> =>
      deliverHit(f.ctx(), f.foe(id), { ...makeHit(player, f.foe(id), { kind: 'swipe', damage, knockback: 0 }), ...extra }),
    /** He falls by the player's blow: awaited until he has a body to be struck. */
    fell(id: number): void {
      expect(f.run(20, () => (f.foe(id).alive() ? true : f.look(at(CAMPFIRE.fire.at, 1)))), `the ${nameOf(id)} has a body`).toBe(true);
      f.hit(id, { heavy: true, pierce: true }, 9999);
      expect(f.foe(id).hp(), `the ${nameOf(id)} is down`).toBeLessThanOrEqual(0);
    },
    /** On the ring, and the battle has begun. */
    begin(): void {
      expect(on(player.pos), 'he is on the ring').toBe(true);
      expect(f.run(12, () => (f.state() === 'fighting' ? true : f.look(chestOf(f.foe(BERSERKER_ID))))), 'the battle begins').toBe(true);
    },
    /** He stands by the well and holds the key for so long: how many times it was emptied. The key is let go first and afterwards. */
    drinks(secs: number): number {
      const to = { ...wellAt(), y: wellAt().y + 1 }, gain = (): GameEvents['maxHealthUp'] => hearts.grown(0, 'well') ?? hearts.sync(0);
      const once = (down: string[]): boolean => battles.drink(player, f.step(f.look(to, down)), FIXED_DT, true, gain);
      f.hold = at(BY_WELL);
      f.put(f.hold, to);
      for (let k = 0; k < 10; k++) once([]);
      let n = 0;
      for (let k = 0; k < Math.round(secs * 60); k++) if (once(['drink'])) n++;
      once([]);
      f.hold = null;
      return n;
    },
    /** What the line at the well says to him where he stands. */
    says: () => battles.line(player, null)?.says,
    /** He dies, and the world goes back as in the game (worldReset.ts, to the start of the run); he comes back at `to`. */
    dieAndReturn(to: Vec3): void {
      f.whole = false;
      f.hold = null;
      player.health.invuln = 0;
      player.receiveHit({ attackerId: 0, kind: 'hazard', damage: 999, knockback: { x: 0, y: 0, z: 0 }, pos: { ...player.pos }, heavy: false }, f.ctx());
      expect(player.alive(), 'he is dead').toBe(false);
      f.run(1);
      resetWorld<SimContext, Actor>(sim, pointOf(null, battles.held), spawns, fortGroups(BUILT), new Set(), [], f.ctx(), {
        forget: () => { forgetSquads(sim.physics); forgetWhites(sim.physics); dropInFlightProjectiles(sim); battles.rewind(); },
        shut: () => [], refill: () => [], settle: () => undefined, spawn: (s) => components.spawnSome(sim, L, s),
      }, battles.held);
      waited.clear();
      risen.clear();
      resumePlayer(player, to, f.ctx());
      eye.cam.snap(to, L.spawns.playerYaw);
    },
  };
  const member = (id: number) => THREE.includes(id);
  sim.events.on('battleReset', (e) => {
    if (e.groupId !== G) return;
    waited.clear();
    risen.clear();
  });
  sim.events.on('enemyTelegraph', (e) => {
    if (!(e.duration > 0)) return;
    if (member(e.enemyId))
      f.warns.push({ id: e.enemyId, kind: e.kind, t: sim.time, who: f.foe(e.enemyId), steps: 0, fromEyes: 0, fromCamera: 0, by: [], where: '', hit: false, open: true });
    else if (on(player.pos)) f.outsiders.push(`${e.enemyId} ${e.kind} at ${sim.time.toFixed(1)} s`);
  });
  sim.events.on('throw', (e) => { if (e.ownerId !== player.id && !member(e.ownerId) && on(player.pos)) f.outsiders.push(`${e.ownerId} throws at ${sim.time.toFixed(1)} s`); });
  sim.events.on('groundTell', (e) => { if (e.ownerId !== player.id && !member(e.ownerId) && on(player.pos)) f.outsiders.push(`${e.ownerId} ${e.kind} at ${sim.time.toFixed(1)} s`); });
  sim.events.on('hit', (e) => {
    if (e.targetId !== player.id || !(e.damage > 0)) return;
    f.lost += e.damage;
    // (the last warning of his before the hit is the one it came from: a combo warns again before its second swing)
    const w = f.warns.filter((q) => q.id === e.attackerId && q.t >= sim.time - 8).pop();
    if (w) w.hit = true;
    const told = !!w || log.some((q) => q.time >= sim.time - 8
      && ((q.type === 'enemyTelegraph' && q.p.enemyId === e.attackerId && (q.p.duration as number) > 0) || (q.type === 'groundTell' && q.p.ownerId === e.attackerId)));
    if (!told) f.unwarned.push(`${e.attackerId} ${e.kind} at ${sim.time.toFixed(2)} s`);
  });
  return f;
}
type Page = ReturnType<typeof page>;
const median = (v: number[]) => (v.length ? [...v].sort((a, b) => a - b)[Math.floor((v.length - 1) / 2)] : NaN);
const s1 = (v: number) => (Number.isFinite(v) ? v.toFixed(1) : '-');
/** All three as at the start: whole, at their posts, unaware, the whites waiting unseen. A sentence for each fault. */
const notAtRest = (f: Page): string[] => THREE.flatMap((id) => {
  const a = f.foe(id), [x, z] = POST.get(id)!, out: string[] = [];
  if (!a) return [`the ${nameOf(id)} is not there`];
  if (a.hp() !== a.maxHp()) out.push(`the ${nameOf(id)} has ${a.hp()} of ${a.maxHp()}`);
  if (Math.hypot(a.pos.x - x, a.pos.z - z) >= 0.5) out.push(`the ${nameOf(id)} is at (${a.pos.x.toFixed(1)}, ${a.pos.z.toFixed(1)}), not at his post`);
  if (a.awareness() !== 'unaware') out.push(`the ${nameOf(id)} is ${a.awareness()}`);
  if (id !== BERSERKER_ID && !f.waits(a)) out.push(`the ${nameOf(id)} does not wait unseen`);
  return out;
});

describe('the campfire, seed 1, all three switches on', () => {
  it('1. the switches are off again after the build, and the level check has nothing on 345', () => {
    const now = SWITCHES.map((s) => s.on), problems = battleProblems(BUILT).filter((q) => q.includes(String(G)));
    const members = BUILT.spawns.enemies.filter((e) => e.groupId === G).map((e) => e.id);
    console.log(`CAMPFIRE LIVE 1 the build: switches ${now.join(', ')} (before it ${WERE.join(', ')}), `
      + `members ${members.join(', ')}, problems on ${G}: ${problems.length ? problems.join(' | ') : 'none'}`);
    expect(now).toEqual(WERE);
    // (without its members the check would have nothing to find)
    expect(members).toEqual([...THREE]);
    expect(problems).toEqual([]);
  }, T);

  it('3. he waits outside: 9 s and it is as it was; 10 s in all and it starts over, all three whole at their posts, and it can be fought again', () => {
    const f = page(at(INSIDE), { whole: true });
    f.begin();
    f.fell(BERSERKER_ID);
    // (a white with a body, to be hurt)
    const body = () => WHITES.find((id) => f.foe(id).alive());
    expect(f.run(20, () => (body() !== undefined ? true : f.look(at(CAMPFIRE.fire.at, 1)))), 'a white has a body').toBe(true);
    const struck = body()!;
    f.hit(struck, {}, 1);
    const hurt = f.foe(struck).hp();
    expect(hurt).toBeLessThan(f.foe(struck).maxHp());
    f.hold = at(LANE);
    f.put(at(LANE));
    expect(on(f.player.pos), 'outside').toBe(false);
    const from = f.view().outside;
    f.run(9 - from, () => f.look(at(ENTRY, 1)));
    const after9 = { state: f.state(), berserker: f.foe(BERSERKER_ID).hp(), white: f.foe(struck).hp(), resets: f.events('battleReset').length, outside: f.view().outside };
    f.run(1.5, () => (f.events('battleReset').length ? true : f.look(at(ENTRY, 1))));
    const resets = f.events('battleReset').map((e) => e.p.groupId);
    f.step();
    const faults = notAtRest(f), again = { state: f.state(), outside: f.view().outside };
    f.hold = null;
    f.put(at(INSIDE));
    f.begin();
    const warned = f.warns.length, fights = f.run(20, () => (f.warns.length > warned ? true : f.look(chestOf(f.foe(BERSERKER_ID)))));
    for (const id of THREE) f.fell(id);
    f.step();
    console.log(`CAMPFIRE LIVE 3 outside: after ${after9.outside.toFixed(2)} s ${after9.state}, `
      + `the berserker ${after9.berserker > 0 ? 'UP' : 'down'}, the ${nameOf(struck)} at ${after9.white} (was ${hurt}); `
      + `after 10 s started over ${resets.length} time(s), ${faults.length ? faults.join('; ') : 'all three whole at their posts'}; `
      + `fought again: ${fights ? 'they warn' : 'NO WARNING'}, then ${f.state()}`);
    expect(after9).toMatchObject({ state: 'fighting', white: hurt, resets: 0 });
    expect(after9.berserker).toBeLessThanOrEqual(0);
    expect(after9.outside).toBeGreaterThan(8.9);
    expect(resets).toEqual([G]);
    expect(again).toEqual({ state: 'waiting', outside: 0 });
    expect(faults).toEqual([]);
    expect(fights, 'they fight again').toBe(true);
    expect(f.state()).toBe('won');
  }, T);

  // ------------------------------------------------------------------------------------------------ twenty fights
  describe('twenty fights each', () => {
    type Who = 'decent' | 'ordinary';
    const MISS: Record<Who, number> = { decent: 0.2, ordinary: 0.5 };
    interface Row {
      who: Who; seed: number; won: boolean; died: boolean; time: number; lost: number; resets: number; thrown: number;
      two: number; turns: number; clashes: number; overran: number;
      mostUp: number; mostWhites: number; tooMany: number; rises: Rise[]; unwarned: string[]; outsiders: string[]; bosses: string[]; others: number; warns: Told[];
    }

    function fight(who: Who, seed: number): Row {
      const angle = seed * 2.399963, f = page(at([LANE[0] + 0.4 * Math.sin(angle), LANE[1] + 0.4 * Math.cos(angle)]), { who: () => true });
      expect(on(f.player.pos), 'he starts in the lane').toBe(false);
      expect([f.player.hp(), f.player.hud().shuriken, (f.player.hud().abilities ?? []).filter((a) => a.unlocked).length], 'four hearts, three shurikens, no power').toEqual([4, 3, 0]);
      const others = f.sim.actors.filter((a) => a.faction === 'enemy' && a.hp() > 0 && !THREE.includes(a.id)).length;
      const cut = beforeBlow(0.15, 'in'), aside = beforeBlow(0.15, 'left');
      // (he rolls through a white's cut and the berserker's combo; aside from the chop, and from the rush by how far off it still is)
      const read: Notice = (k) => {
        if (k.id !== BERSERKER_ID) return cut(k);
        const v = f.foe(k.id).view();
        if (v.telegraph === 'slash') return cut(k);
        if (v.telegraph !== 'rush' && v.anim !== 'rush') return aside(k);
        const d = Math.max(0, Math.hypot(k.enemy.pos.x - k.him.pos.x, k.enemy.pos.z - k.him.pos.z) - 0.9);
        return { at: Math.max(k.shownAt + 0.25, Math.max(k.t, k.shownAt + BERSERKER.rush.telegraph) + d / BERSERKER.rush.speed - 0.15 + (k.u * 2 - 1) * 0.04), way: 'left' };
      };
      // (ordinary: somewhere from 0.4 s before the blow to its very moment)
      const notice: Notice = who === 'decent' ? read : (k) => {
        const n = read(k);
        return n && { ...n, at: Math.max(k.shownAt + 0.25, n.at + 0.15 - 0.4 * k.u) };
      };
      const bot = fighterBot({
        eye: f.eye, seed, physics: f.sim.physics, notice, miss: MISS[who],
        view: (id) => { const a = f.foe(id); return a && a.hp() > 0 ? a.view() : null; },
        // (the den's sorcererBot hands everybody but a sorcerer to this same sword, with the same dice)
        swords: guardBreaker(decentBot(hintFor())),
        // (all of them come from farther off than a red's 3.2 m; a white in its portal is told by its own event)
        windupWithin: 12,
        blowAt: ({ view: v, shownAt, duration, distance }) => shownAt + duration
          + (v.telegraph === 'slam' ? BERSERKER.chop.flight : v.telegraph === 'rush' ? Math.max(0, distance - 0.9) / BERSERKER.rush.speed : 0),
      });
      const lag = seed % 4, queue: (InputState | null)[] = [], p = f.player, [cx, cz] = CAMPFIRE.ring.at;
      let seenLog = 0;
      while (f.sim.time < 240 && p.alive() && f.state() !== 'won') {
        const events = f.log.slice(seenLog);
        seenLog = f.log.length;
        let act = bot.decide(senseFor(f.sim, p, f.living(), events));
        // (he fights on the ring: whenever he is off it he comes in, out of the lane by its mouth, from elsewhere straight towards the middle)
        if (!on(p.pos) && !act?.pressed.dodge) {
          const r = 9 / ringD(p.pos.x, p.pos.z), to: P2 = p.pos.z < CAMPFIRE.ring.at[1] - 8 && p.pos.x > cx + 5 ? ENTRY : [cx + (p.pos.x - cx) * r, cz + (p.pos.z - cz) * r];
          act = f.look(at(to, 1), ['forward']);
        }
        queue.push(act);
        f.step(queue.length > lag ? queue.shift()! : null);
      }
      const stats = f.turnStats();
      return {
        who, seed, won: f.state() === 'won' && p.alive(), died: !p.alive(), time: f.sim.time, lost: f.lost,
        resets: f.events('battleReset').filter((e) => e.p.groupId === G).length,
        thrown: f.events('throw').filter((e) => e.p.ownerId === p.id).length, two: f.two, ...stats,
        mostUp: f.mostUp, mostWhites: f.mostWhites, tooMany: f.tooMany, rises: f.rises, unwarned: f.unwarned, outsiders: f.outsiders, others,
        warns: f.warns.map(({ who: _, ...w }): Told => w),
        bosses: f.events('bossEngaged').map((e) => `${String(e.p.boss ?? e.p.name)} at ${e.time.toFixed(1)} s`),
      };
    }
    const done = new Map<Who, Row[]>();
    const rowsOf = (who: Who): Row[] => {
      if (!done.has(who)) done.set(who, Array.from({ length: 20 }, (_, k) => fight(who, k + 1)));
      return done.get(who)!;
    };
    const both = (): Row[] => [...rowsOf('decent'), ...rowsOf('ordinary')];
    const sum = (rows: Row[], of: (r: Row) => number) => rows.reduce((n, r) => n + of(r), 0);
    const tag = (r: Row) => `${r.who} ${r.seed}`;

    it.each([['decent', 16], ['ordinary', 0]] as [Who, number][])('4. a %s player wins %i of 20 or more', (who, bar) => {
      const rows = rowsOf(who), won = rows.filter((r) => r.won), lost = rows.map((r) => r.lost);
      console.log(`CAMPFIRE LIVE 4 ${who}: won ${won.length}/20${bar ? ` (bar ${bar})` : ` (${won.length >= 10 ? 'reaches' : 'DOES NOT REACH'} 10; no bar)`}, `
        + `died ${rows.filter((r) => r.died).length}, not over in 240 s ${rows.filter((r) => !r.won && !r.died).length}; `
        + `hearts lost median ${median(lost)}, worst ${Math.max(...lost)}; time of a win median ${s1(median(won.map((r) => r.time)))} s, longest ${s1(Math.max(...won.map((r) => r.time)))} s; `
        + `started over ${sum(rows, (r) => r.resets)} times; shurikens thrown ${sum(rows, (r) => r.thrown)}`);
      expect(sum(rows, (r) => r.warns.length), 'they fought').toBeGreaterThan(0);
      expect(won.length).toBeGreaterThanOrEqual(bar);
    }, T);

    it('2. never more than two of the three up at once, one white while the berserker lives, the second only after somebody has fallen', () => {
      const rows = both(), rises = rows.flatMap((r) => r.rises), seconds = rises.filter((q) => q.second);
      const early = rows.flatMap((r) => r.rises.filter((q) => q.second && q.fallen < 1).map((q) => `${tag(r)}: ${q.id} at ${q.t.toFixed(1)} s`));
      console.log(`CAMPFIRE LIVE 2 up at once: at most ${Math.max(...rows.map((r) => r.mostUp))}, `
        + `whites beside the living berserker at most ${Math.max(...rows.map((r) => r.mostWhites))}, steps with too many ${sum(rows, (r) => r.tooMany)}; `
        + `${rises.length} came up, ${seconds.length} of them as the second, ${early.length} of those before anybody had fallen${early.length ? `: ${early.slice(0, 6).join(', ')}` : ''}`);
      expect(rises.length, 'whites came up').toBeGreaterThan(0);
      expect(seconds.length, 'a second white came up').toBeGreaterThan(0);
      expect(Math.max(...rows.map((r) => r.mostUp)), 'two were up together').toBe(2);
      expect(sum(rows, (r) => r.tooMany)).toBe(0);
      expect(early).toEqual([]);
    }, T);

    it('5. no hit without a warning, never two warnings open at once, no turn taken over another\'s', () => {
      const rows = both(), unwarned = rows.flatMap((r) => r.unwarned.map((q) => `${tag(r)}: ${q}`));
      console.log(`CAMPFIRE LIVE 5 warnings ${sum(rows, (r) => r.warns.length)}, hearts lost ${sum(rows, (r) => r.lost)}; `
        + `unwarned hits ${unwarned.length}${unwarned.length ? ` (${unwarned.slice(0, 6).join(', ')})` : ''}, `
        + `steps with two warnings open ${sum(rows, (r) => r.two)}, `
        + `turns taken over another's ${sum(rows, (r) => r.clashes)} of ${sum(rows, (r) => r.turns)}, turns nobody ended in time ${sum(rows, (r) => r.overran)}`);
      expect(sum(rows, (r) => r.warns.length), 'warnings').toBeGreaterThan(0);
      expect(sum(rows, (r) => r.lost), 'hits').toBeGreaterThan(0);
      expect(sum(rows, (r) => r.turns), 'turns').toBeGreaterThan(0);
      expect(unwarned).toEqual([]);
      expect(rows.filter((r) => r.two).map(tag)).toEqual([]);
      expect(rows.filter((r) => r.clashes).map(tag)).toEqual([]);
    }, T);

    it('6. zero hidden warnings: none that ends in a hit is hidden from his eyes for the whole of its first half second', () => {
      const all = both().flatMap((r) => r.warns.map((w) => ({ w, r }))), hits = all.filter(({ w }) => w.hit), misses = all.filter(({ w }) => !w.hit);
      const full = (n: number, w: Told) => w.steps > 0 && n === w.steps, part = (n: number, w: Told) => n > 0 && n < w.steps;
      const split = (q: typeof all, of: 'fromEyes' | 'fromCamera') =>
        `all through ${q.filter(({ w }) => full(w[of], w)).length}, for part of it ${q.filter(({ w }) => part(w[of], w)).length}`;
      const count = (q: typeof all) => `${q.length} (hidden from his eyes ${split(q, 'fromEyes')}; from the camera ${split(q, 'fromCamera')})`;
      const tell = ({ w, r }: (typeof all)[number]) =>
        `${tag(r)}, ${w.t.toFixed(1)} s: the ${nameOf(w.id)}'s ${w.kind}, ${w.fromEyes} of ${w.steps} steps behind ${w.by.join(' + ')}, ${w.where}`;
      const hidden = (q: typeof all) => q.filter(({ w }) => w.fromEyes > 0);
      const whole = hits.filter(({ w }) => full(w.fromEyes, w)), unread = hits.filter(({ w }) => w.steps === 0);
      console.log(`CAMPFIRE LIVE 6 warnings that hit ${count(hits)}; that did not ${count(misses)}; `
        + `hidden and hit: ${hidden(hits).map(tell).join(' | ') || 'none'}; `
        + `hidden and no hit: ${hidden(misses).map(tell).join(' | ') || 'none'}`);
      expect(hits.length, 'warnings that hit').toBeGreaterThan(0);
      // (a hit whose warning was never looked at would pass unseen)
      expect(unread.map(({ w, r }) => `${tag(r)}: ${w.id} ${w.kind} at ${w.t.toFixed(1)} s`), 'warnings not looked at').toEqual([]);
      expect(whole.map(tell)).toEqual([]);
    }, T);

    it('7. with everyone alive nobody from outside begins an attack on him on the ring, and no boss\'s fight starts from there', () => {
      const rows = both(), out = rows.flatMap((r) => r.outsiders.map((q) => `${tag(r)}: ${q}`)), bosses = rows.flatMap((r) => r.bosses.map((q) => `${tag(r)}: ${q}`));
      console.log(`CAMPFIRE LIVE 7 ${rows.length} fights with at least ${Math.min(...rows.map((r) => r.others))} others alive: `
        + `attacks from outside ${out.length}${out.length ? ` (${out.slice(0, 8).join(', ')})` : ''}, `
        + `bosses' fights begun ${bosses.length}${bosses.length ? ` (${bosses.slice(0, 8).join(', ')})` : ''}`);
      expect(rows).toHaveLength(40);
      expect(Math.min(...rows.map((r) => r.others)), 'the others are there').toBeGreaterThan(0);
      expect(BUILT.spawns.enemies.some(isKing), 'the King is on the map').toBe(true);
      expect(sum(rows, (r) => r.warns.length), 'they fought').toBeGreaterThan(0);
      expect(out).toEqual([]);
      expect(bosses).toEqual([]);
    }, T);
  });

  // ------------------------------------------------------------------------------------------------ the well
  it('8. the well: shut before and in the fight and after his death in it; open once the third has fallen: one heart more, full hearts, once', () => {
    const f = page(at(BY_WELL), { whole: true });
    // --- before: the well hides him from the berserker, so nothing but its lid refuses him
    const before = { drinks: f.drinks(1.5), says: f.says(), state: f.state() };
    // --- in the fight
    f.put(at(INSIDE));
    f.begin();
    const during = { drinks: f.drinks(3), says: f.says(), state: f.state() };
    // --- two have fallen, and he dies
    f.put(at(INSIDE));
    f.fell(BERSERKER_ID);
    f.fell(WHITES[0]);
    f.dieAndReturn(at(LANE));
    f.whole = true;
    f.hold = at(LANE);
    f.run(0.5);
    const faults = notAtRest(f), back = f.state();
    const dead = { drinks: f.drinks(1.5), says: f.says(), state: f.state() };
    // --- won
    f.put(at(INSIDE));
    f.begin();
    f.fell(BERSERKER_ID);
    f.fell(WHITES[0]);
    f.step();
    const two = { state: f.state(), opened: f.events('wellOpened').length };
    f.fell(WHITES[1]);
    f.step();
    const won = f.state(), opened = f.events('wellOpened').map((e) => e.p.groupId), max = f.player.maxHp();
    // (hurt, so that full hearts are something he is given)
    f.whole = false;
    f.player.health.hp = 2;
    const first = f.drinks(4), hearts = [f.player.hp(), f.player.maxHp()], second = f.drinks(3), drunk = f.events('wellDrunk').map((e) => e.p.groupId);
    console.log(`CAMPFIRE LIVE 8 the well: before ${before.drinks} drinks (${before.state}, ${before.says?.kind}), in the fight ${during.drinks} (${during.state}, ${during.says?.kind}), `
      + `after his death ${dead.drinks} (${back}, ${faults.length ? faults.join('; ') : 'all three back'}); `
      + `won: open, ${first} drink, hearts 2 of ${max} -> ${hearts.join(' of ')}, a second try ${second}`);
    expect(before).toEqual({ drinks: 0, says: { kind: 'well', left: 3 }, state: 'waiting' });
    expect(during).toMatchObject({ drinks: 0, says: { kind: 'well' }, state: 'fighting' });
    expect(faults, 'after his death').toEqual([]);
    expect(back).toBe('waiting');
    expect(dead).toEqual({ drinks: 0, says: { kind: 'well', left: 3 }, state: 'waiting' });
    expect(two, 'two are down').toEqual({ state: 'fighting', opened: 0 });
    expect(won).toBe('won');
    expect(opened).toEqual([G]);
    expect(first, 'he drinks once').toBe(1);
    expect(max).toBe(PLAYER.hearts.start);
    expect(hearts).toEqual([max + 1, max + 1]);
    expect(second, 'a second drink').toBe(0);
    expect(drunk).toEqual([G]);
  }, T);

  // ------------------------------------------------------------------------------------------------ the King
  it('9. the return point: the King fallen, he stands there for 20 s: none of the three wakes, turns or leaves the ring, 20 of 20', () => {
    const bad: string[] = [];
    let quiet = 0, moved = 0, turned = 0;
    for (let k = 0; k < 20; k++) {
      const f = page(at(RETURN), { who: () => true, whole: true }), king = f.foe(kingSpawn().id);
      const here = { x: RETURN[0], y: f.sim.physics.groundHeight(RETURN[0], RETURN[1], RETURN_FLOOR + 1.5).y + 0.02, z: RETURN[1] };
      f.put(here);
      f.hold = here;
      f.step();
      for (let n = 0; n < 10 && king.hp() > 0; n++) deliverHit(f.ctx(), king, makeHit(f.player, king, { kind: 'swipe', damage: 9999, knockback: 0, heavy: true }));
      expect(king.hp(), 'the King is down').toBeLessThanOrEqual(0);
      const faults = notAtRest(f), was = new Map(THREE.map((id) => [id, { pos: { ...f.foe(id).pos }, yaw: f.foe(id).yaw }]));
      const yaw = (k * Math.PI) / 10, to = { x: here.x + Math.sin(yaw) * 10, y: here.y + 1, z: here.z + Math.cos(yaw) * 10 };
      f.run(20, () => {
        for (const id of THREE) {
          const a = f.foe(id), w = was.get(id)!, far = distXZ(a.pos, w.pos), by = Math.abs(angleDiff(a.yaw, w.yaw));
          [moved, turned] = [Math.max(moved, far), Math.max(turned, by)];
          if (a.awareness() !== 'unaware' || !on(a.pos) || far > 0.5 || by > 0.1 || (id !== BERSERKER_ID && !f.waits(a))) {
            faults.push(`the ${nameOf(id)} at ${f.sim.time.toFixed(1)} s: ${a.awareness()}, ${far.toFixed(2)} m from where he was, turned ${((by * 180) / Math.PI).toFixed(0)}°`);
            return true;
          }
        }
        if (f.state() !== 'waiting') faults.push(`the battle is ${f.state()} at ${f.sim.time.toFixed(1)} s`);
        // (every other time he runs on the spot: steps are heard; the way he looks goes once round over the 20)
        return faults.length ? true : f.look(to, k % 2 ? ['forward'] : []);
      });
      if (faults.length) bad.push(`${k}: ${faults[0]}`);
      else quiet++;
    }
    console.log(`CAMPFIRE LIVE 9 the return point: quiet ${quiet} of 20; at most ${moved.toFixed(2)} m from where they were, `
      + `turned at most ${((turned * 180) / Math.PI).toFixed(1)}°${bad.length ? `; ${bad.join(' | ')}` : ''}`);
    expect(bad).toEqual([]);
    expect(quiet).toBe(20);
  }, T);

  it("10. the King's fight outranks it: he steps onto the ring in it, and the three sit, do nothing, cannot be hurt, the well shut; they wake no sooner than 3 s after its end", () => {
    const spawn = kingSpawn(), court: Vec3 = { x: spawn.pos.x + 2, y: spawn.pos.y, z: spawn.pos.z + 6 };
    const f = page(court, { who: (e) => e.groupId === spawn.groupId, whole: true }), king = f.foe(spawn.id), fights = () => isBossActor(king) && king.hp() > 0 && king.bossInfo().engaged;
    // (in front of him in his own court: he takes up the fight by his own eyes, as in the game)
    f.hold = court;
    expect(f.run(8, () => (fights() ? true : f.look(chestOf(king)))), 'the King takes up his fight').toBe(true);
    f.step();
    const asleep = f.state(), bad: string[] = [], was = new Map(THREE.map((id) => [id, { pos: { ...f.foe(id).pos }, yaw: f.foe(id).yaw }]));
    const still = (when: string): void => {
      for (const id of THREE) {
        const a = f.foe(id), w = was.get(id)!;
        if (a.awareness() !== 'unaware' || distXZ(a.pos, w.pos) > 0.5 || Math.abs(angleDiff(a.yaw, w.yaw)) > 0.1 || a.hp() !== a.maxHp())
          bad.push(`the ${nameOf(id)} ${when}: ${a.awareness()}, ${distXZ(a.pos, w.pos).toFixed(2)} m off, ${a.hp()} of ${a.maxHp()}`);
      }
      if (f.state() !== 'asleep') bad.push(`${when} the battle is ${f.state()}`);
    };
    f.hold = at(LANE);
    f.put(at(LANE));
    f.run(0.5);
    f.hold = at(INSIDE);
    f.put(at(INSIDE));
    f.run(6, () => {
      still('while he stands before them');
      return bad.length ? true : f.look(chestOf(f.foe(BERSERKER_ID)));
    });
    // (only the berserker has a body to strike: the whites refuse every blow while they wait, asleep or not)
    const harm = THREE.map((id) => f.hit(id, { heavy: true }, 50).damage);
    f.step();
    still('after his blows');
    const well = { drinks: f.drinks(1.5), says: f.says() };
    still('after he has tried the well');
    const lasting = fights(), warned = f.warns.length;
    f.hold = at(INSIDE);
    f.put(at(INSIDE));
    f.step();
    for (let n = 0; n < 10 && king.hp() > 0; n++) deliverHit(f.ctx(), king, makeHit(f.player, king, { kind: 'swipe', damage: 9999, knockback: 0, heavy: true }));
    const down = f.sim.time;
    let woke = NaN;
    // (his men on the ring may keep it asleep for BATTLE.visitor.s more: the rule's own longest)
    f.run(BATTLE.wakeAfter + BATTLE.visitor.s + 15, () => {
      if (f.living().some((a) => a.awareness() !== 'unaware' || (a.id !== BERSERKER_ID && !f.waits(a)))) {
        woke = f.sim.time - down;
        return true;
      }
      return f.look(chestOf(f.foe(BERSERKER_ID)));
    });
    console.log(`CAMPFIRE LIVE 10 in the King's fight the battle is ${asleep}; the three ${bad.length ? bad.slice(0, 4).join('; ') : 'sit'}, `
      + `warnings ${warned}, harm done them ${harm.join(', ')}; the well: ${well.drinks} drinks, says ${JSON.stringify(well.says)}; `
      + `the first of them wakes ${Number.isFinite(woke) ? `${woke.toFixed(2)} s` : 'NEVER'} after the King's fall`);
    expect(lasting, "the King's fight lasted all the while").toBe(true);
    expect(king.hp(), 'the King is down').toBeLessThanOrEqual(0);
    expect(asleep).toBe('asleep');
    expect(bad).toEqual([]);
    expect(warned).toBe(0);
    expect(harm).toEqual([0, 0, 0]);
    expect(well).toEqual({ drinks: 0, says: { kind: 'wellShut', name: 'the Bandit King' } });
    expect(woke, 'they do wake, and not before').toBeGreaterThanOrEqual(BATTLE.wakeAfter - 2 * FIXED_DT);
  }, T);
});
