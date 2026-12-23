// THE LAST RESORT (player.ts `stuckInStone`, main.ts `freeFromStone`): 5 s in a solid and his net has found no place for him: the game puts
// him back by its own way back after a death, with the hearts he had. The real player, bosses, gates and `resetWorld`, in main.ts's order.
//
// STAGED throughout: nothing in the game drops stones on a player. They hold him (`stonesOn`), his walked ground is taken from him each step,
// and they are gone as the way back begins: they are no part of the level.
import { describe, expect, it } from 'vitest';
import { BarredGates } from '../core/barredGates';
import type { Action, Actor, EnemySpawn, Fort, Level, SimContext, Solid } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { GateController } from '../core/gates';
import { emptyInput } from '../core/input';
import { box3, boxesOverlap, type Box3, type Vec3 } from '../core/math';
import { bodyBox } from '../core/physics';
import { Sim } from '../core/sim';
import { terrainFromFn } from '../core/terrain';
import { makeTestLevel } from '../core/testLevel';
import { forgetSquads, prepareNav } from '../mechanics/enemies';
import { forgetWhites } from '../mechanics/phantom';
import { createPlayer, type Player } from '../mechanics/player';
import { phaseKit } from '../mechanics/player/jumpkit';
import { inp, rig, type InputSpec, type Rig } from '../mechanics/player/testkit';
import { fireField } from '../mechanics/shared/fire';
import { buildJourney } from '../world';
import mainText from './main.ts?raw';
import { components } from './registry';
import { BossFights, dropInFlightProjectiles, previousShrinePos, resolveResumePose, resumePlayer, resumePoint, searchReturnPose } from './resume';
import { fortGroups, type FortGroup } from './runSave';
import { comeBack, pointOf, resetWorld, type WorldPoint } from './worldReset';

const T = { timeout: 240_000 };
/** The count's length (player.ts STUCK_IN_STONE_S), in steps. */
const FIVE_S = Math.round(5 / FIXED_DT);
/** main.ts: from his death to the way back. */
const DEATH_BEAT_S = 2.2;
/** The net's own depth (player.ts UNSTUCK_IN_D). */
const DEEP = 0.02;

const at = (v: Vec3): string => `(${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)})`;
const S = (id: number, box: Box3, extra: Partial<Solid> = {}): Solid => ({ id, box, material: 'stone', ...extra });
const hid = (p: Player): { trail: Vec3[]; stoneT: number } => p as unknown as { trail: Vec3[]; stoneT: number };
/** His body 2 cm smaller on every side: touching is not being in. */
const inner = (p: Player): Box3 => {
  const b = p.bounds();
  return box3(b.min.x + DEEP, b.min.y + DEEP, b.min.z + DEEP, b.max.x - DEEP, b.max.y - DEEP, b.max.z - DEEP);
};
const inStone = (sim: Sim, p: Player): boolean => sim.physics.querySolids(inner(p)).length > 0;

// ------------------------------------------------------------------------------------------------ the way back, as main.ts has it
interface Run {
  sim: Sim;
  level: Level;
  player: Player;
  gates: GateController | null;
  barred: BarredGates | null;
  fights: BossFights;
  groups: FortGroup[];
  spawns: EnemySpawn[];
  point: WorldPoint;
  runSpawn: { pos: Vec3; yaw: number };
  shrineId: number | null;
  /** The staged stones that hold him now. */
  stones: Solid[];
}
const ctxOf = (sim: Sim): SimContext => sim.context(emptyInput(), FIXED_DT);
const deathPose = (r: Run): Vec3 => {
  const pt = resumePoint(r.level, r.shrineId, r.runSpawn);
  return resolveResumePose(r.sim.physics, pt, null, r.runSpawn.pos, previousShrinePos(r.level, pt.shrineId)).pos;
};
/** A bare run on a small level: no enemy, no gate. */
const bare = (sim: Sim, player: Player, spawn: Vec3): Run => ({
  sim, level: sim.level, player, gates: null, barred: null, fights: new BossFights(), groups: [], spawns: [], point: pointOf(null),
  runSpawn: { pos: { ...spawn }, yaw: 0 }, shrineId: null, stones: [],
});

/** The stones are in the dynamic list, with everything that was there already (the gates write that list anew whenever one moves). */
function hold(r: Run): void {
  const on = r.sim.physics.dynamicSolids();
  if (r.stones.every((s) => on.includes(s))) return;
  r.sim.physics.setDynamicSolids([...on.filter((s) => !r.stones.includes(s)), ...r.stones]);
}
function takeAway(r: Run): void {
  if (!r.stones.length) return;
  r.sim.physics.setDynamicSolids(r.sim.physics.dynamicSolids().filter((s) => !r.stones.includes(s)));
  r.stones = [];
}

/**
 * `rewind` + `resumeAfterDeath` of main.ts; for the last resort (`dead` false) `freeFromStone` round them: the hearts he had are kept.
 * Left out: pickups, finds, the keepers' line, the camera, the save (none of them is in these runs).
 */
function wayBack(r: Run, dead: boolean): void {
  const { sim, level, player } = r, hp = player.hp();
  takeAway(r);
  comeBack({
    due: false, gates: () => r.barred?.step(), point: () => undefined,
    rewind: () => {
      const back = resetWorld<SimContext, Actor>(sim, r.point, r.spawns, r.groups, r.fights.beaten, [...r.fights.engaged].map(([fortId, enemyId]) => ({ fortId, enemyId })), ctxOf(sim), {
        forget: () => {
          forgetSquads(sim.physics);
          forgetWhites(sim.physics);
          dropInFlightProjectiles(sim);
          fireField(sim.physics).clear(ctxOf(sim));
        },
        shut: (opened) => r.barred?.reset(opened) ?? [],
        refill: () => [],
        spawn: (s) => components.spawnSome(sim, level, s),
        settle: () => r.barred?.restore(),
      });
      components.forgetKills(back);
      // (after the world: his place is judged against the gates as they stand now)
      resumePlayer(player, deathPose(r), ctxOf(sim));
    },
  });
  if (!dead) player.keepHearts(hp);
}

/** One step in the game's order: the simulation, `between` (where main.ts comes back), the gates. `whole`: full hearts after it. */
function step(r: Run, o: { input?: InputSpec; whole?: boolean; between?: () => void } = {}): void {
  const ctx = r.sim.step(inp(o.input ?? {}), FIXED_DT);
  if (o.whole) r.player.restore(ctx);
  o.between?.();
  r.gates?.step();
  r.barred?.step();
}
/** One step in the stones, with no ground he walked. */
function stepHeld(r: Run, o: Parameters<typeof step>[1] = {}): void {
  hid(r.player).trail.length = 0;
  hold(r);
  step(r, o);
}
/** A real death (main.ts `__rnRun.kill`) and its beat. */
function die(r: Run, beat: number): void {
  const p = r.player;
  for (let k = 0; k < 600 && p.alive(); k++) {
    p.receiveHit({ attackerId: 0, kind: 'hazard', damage: 999, knockback: { x: 0, y: 0, z: 0 }, pos: { ...p.pos }, heavy: true }, ctxOf(r.sim));
    if (p.alive()) step(r);
  }
  expect(p.alive(), 'he is dead').toBe(false);
  for (let k = 0; k < Math.round(beat / FIXED_DT); k++) step(r);
}

/**
 * Three stones on him, from +x, −x and +z, 6 m over his feet. Physics finds no way out: out of each of them, the short way along x or z ends in
 * another; and none lets him walk out past its middle. His own middle lies in two of them, so the net has no place in sight either.
 */
const stonesOn = (q: Vec3): Solid[] => [
  S(990_001, box3(q.x - 0.05, q.y - 1, q.z - 1.2, q.x + 1.2, q.y + 6, q.z + 0.6)),
  S(990_002, box3(q.x - 1.2, q.y - 1, q.z - 1.2, q.x + 0.05, q.y + 6, q.z + 0.6)),
  S(990_003, box3(q.x - 1, q.y - 1, q.z + 0.2, q.x + 1, q.y + 6, q.z + 1)),
];

// ------------------------------------------------------------------------------------------------ 1. the bosses
const BUILT = buildJourney(1);
const FORTS = BUILT.forts.filter((f) => BUILT.spawns.enemies.some((e) => e.id === f.bossSpawnId));

/** He stands in the court of fort `id`, the fight is on, the doors (if it has any) are shut, the boss is hurt. */
function inFight(id: number) {
  const level = structuredClone(BUILT) as Level;
  const fort = level.forts.find((f) => f.id === id)!, c = fort.courtyard;
  const sim = new Sim(level, { activation: true });
  const barred = level.barredGates?.length ? new BarredGates(sim) : null;
  const gates = new GateController(sim, { swing: true, ...(barred ? { extraSolids: () => barred.solids() } : {}) });
  barred?.composeWith(() => gates.refresh());
  // (made where the run starts: the net's own anchors lie there, as in the game, and not in the court)
  const player = components.createPlayer(sim, level) as Player;
  components.spawnEnemies(sim, level);
  prepareNav(sim.physics);
  // the shrine he has reached: the nearest one before the court, on the way north
  const south = (fort.sealInside ?? c).min.z, mid = { x: (c.min.x + c.max.x) / 2, z: (c.min.z + c.max.z) / 2 };
  const shrine = level.checkpoints.filter((q) => q.shrine && q.pos.z < south)
    .sort((a, b) => Math.hypot(a.pos.x - mid.x, a.pos.z - mid.z) - Math.hypot(b.pos.x - mid.x, b.pos.z - mid.z))[0];
  const r: Run = {
    sim, level, player, gates, barred, fights: new BossFights(), groups: fortGroups(level),
    spawns: level.spawns.enemies.map((e) => ({ ...e, pos: { ...e.pos } })),
    point: { ...pointOf(null), opened: barred?.openedIds() ?? [] },
    runSpawn: { pos: { ...level.spawns.player }, yaw: level.spawns.playerYaw }, shrineId: shrine?.id ?? null, stones: [],
  };
  const boss = r.spawns.find((e) => e.id === fort.bossSpawnId)!;
  const back = deathPose(r);
  player.deathPoint = () => back;

  const log: string[] = [], tells = new Set<string>(), seen = { tells: 0 };
  sim.events.on('bossEngaged', (e) => { r.fights.engage(e.fortId, e.enemyId); log.push(`engaged ${e.fortId}`); });
  sim.events.on('bossDisengaged', (e) => { r.fights.disengage(e.fortId); log.push(`disengaged ${e.fortId}`); });
  sim.events.on('bossDefeated', (e) => { r.fights.defeat(e.fortId); log.push(`defeated ${e.fortId}`); });
  sim.events.on('playerDied', () => log.push('died'));
  sim.events.on('groundTell', (e) => { if (e.litEvent) { tells.add(`${e.ownerId}:${e.tellId}`); seen.tells++; } });
  sim.events.on('groundTellCancel', (e) => void tells.delete(`${e.ownerId}:${e.tellId}`));
  sim.events.on('groundTellEnd', (e) => void tells.delete(`${e.ownerId}:${e.tellId}`));

  const him = (): Actor => sim.actors.find((a) => a.id === boss.id)!;
  const strike = (damage: number): void => {
    const a = him();
    a.receiveHit({ attackerId: player.id, kind: 'heavy', damage, knockback: { x: 0, y: 0, z: 0 }, pos: { ...a.pos }, heavy: true }, ctxOf(sim));
  };
  /** Steps with full hearts until `until`, at most `seconds`: is it so? */
  const wait = (seconds: number, until: () => boolean): boolean => {
    for (let k = 0; k < seconds / FIXED_DT && !until(); k++) step(r, { whole: true });
    return until();
  };

  step(r, { whole: true });
  const spot = searchReturnPose(sim.physics, { x: mid.x, y: boss.pos.y, z: mid.z }, 6);
  expect(spot, `${fort.name}: a place to stand in the court`).not.toBeNull();
  player.teleport(spot!, ctxOf(sim), 0);
  const on = (): boolean => r.fights.engaged.has(id);
  let woken = 'by sight';
  if (!wait(12, on)) {
    woken = 'by a blow';
    strike(1);
    wait(1, on);
  }
  expect(on(), `${fort.name}: the fight has begun`).toBe(true);
  if (fort.gate) expect(wait(20, () => gates.isClosed(id)), `${fort.name}: the doors are shut`).toBe(true);
  // hurt, not beaten: a blow every half second; one who slips every blow (the Ronin) is struck when he is open, after the first 5 s
  const hurt = (): boolean => him().hp() < him().maxHp();
  for (let k = 0; k < 90 / FIXED_DT && !hurt(); k++) {
    const open = (him() as Actor & { exposed?(): boolean }).exposed?.() === true;
    if (k < FIVE_S ? k % 30 === 0 : open) strike(20);
    step(r, { whole: true });
  }
  expect(hurt(), `${fort.name}: he is hurt`).toBe(true);
  // back in the middle, on his feet (a blow may have thrown him anywhere)
  player.teleport(spot!, ctxOf(sim), 0);
  step(r, { whole: true });
  expect(wait(5, () => player.motor.grounded && player.motor.mode === 'ground'), `${fort.name}: he stands`).toBe(true);
  expect([on(), hurt(), him().alive(), log.filter((l) => l !== `engaged ${id}`)], `${fort.name}: one fight, still on`).toEqual([true, true, true, []]);
  if (fort.gate) expect(gates.isClosed(id)).toBe(true);

  /** Everything the way back is about, as it stands now. */
  const world = () => ({
    enemies: sim.actors.filter((a) => a.faction === 'enemy' && a.hp() > 0).sort((a, b) => a.id - b.id).map((a) => `${a.id} at ${at(a.pos)} hp ${a.hp()}/${a.maxHp()}`),
    gates: level.forts.map((f) => ({ fort: f.id, closed: gates.isClosed(f.id), closing: gates.isClosing(f.id), sealed: gates.isSealed(f.id), warded: gates.isWarded(f.id) })),
    lifted: barred?.openedIds() ?? [],
    place: at(player.pos),
  });
  return { r, fort, boss, him, strike, log, tells, seen, world, woken };
}
type Fight = ReturnType<typeof inFight>;

/** What must be so in the very step of the way back, whichever way he came to it. */
function freshWorld(f: Fight, old: Actor): void {
  const now = f.him();
  expect(now === old, 'a new boss, not the one he fought').toBe(false);
  expect(Math.hypot(now.pos.x - f.boss.pos.x, now.pos.z - f.boss.pos.z), 'metres from his post').toBeLessThanOrEqual(1);
  expect(now.hp(), 'whole again').toBe(now.maxHp());
  expect([...f.tells], 'announced marks nobody has settled').toEqual([]);
  expect(f.r.sim.projectiles.length, 'projectiles').toBe(0);
  expect(components.hudView(f.r.sim, false).boss, 'his health bar').toBeNull();
}

describe('stuck in stone in a boss fight: the fight ends as by a death', () => {
  it('the journey has bosses with forts', () => {
    console.log(`LAST bosses: ${FORTS.map((f) => `${f.name}${f.gate ? '' : ' (no gate)'}`).join('; ')}`);
    expect(FORTS.length).toBeGreaterThan(0);
  });

  for (const { id, name } of FORTS)
    it(`${name}: 5 s, then the same world as after a real death`, T, () => {
      // Breaks if: the way back leaves out `resetWorld`, the boss's `retire` (its one bossDisengaged, its marks), the projectiles or the
      // gates; or the last resort takes any other way than a death does.
      const f = inFight(id), { r, fort, him, log, tells } = f, { player, sim } = r;
      const old = him(), oldHp = `${old.hp().toFixed(0)}/${old.maxHp()}`, returns = player.unstuckReturns;
      r.stones = stonesOn(player.pos);
      // A fort without a gate has no sealed box, so there the net sends him to where a death would (its own last step). To see the last
      // resort in that court, a stone stands on each of those places too.
      if (!fort.gate) for (const [i, q] of [player.respawnPoint, player.deathPoint!()!].entries()) r.stones.push(S(990_010 + i, box3(q.x - 1, q.y - 1, q.z - 1, q.x + 1, q.y + 6, q.z + 1)));
      let steps = 0, after: ReturnType<Fight['world']> | null = null, openTells = 0, shots = 0;
      while (!after && steps < FIVE_S + 30) {
        steps++;
        stepHeld(r, { whole: true, between: () => {
          expect(player.unstuckReturns, `the net found him a place at step ${steps}: ${at(player.pos)}. The stage is wrong`).toBe(returns);
          expect(inStone(sim, player), `out of the stones at step ${steps}, at ${at(player.pos)}. The stage is wrong`).toBe(true);
          if (!player.stuckInStone) return;
          expect([r.fights.engaged.has(id), log.includes(`disengaged ${id}`)], 'the fight was on till this step').toEqual([true, false]);
          openTells = tells.size;
          shots = sim.projectiles.length;
          wayBack(r, false);
          after = f.world();
          freshWorld(f, old);
        } });
      }
      expect(after, `never called for in ${steps} steps`).not.toBeNull();
      expect(Math.abs(steps - FIVE_S), `called for at step ${steps}`).toBeLessThanOrEqual(2);
      expect(inStone(sim, player), 'free').toBe(false);
      for (let k = 0; k < FIVE_S; k++) step(r);
      expect(log.filter((l) => l !== `engaged ${id}`), 'one end of one fight, and no death').toEqual([`disengaged ${id}`]);
      expect(log.filter((l) => l === `engaged ${id}`).length, 'and no new fight in 5 s').toBe(1);
      expect([r.fights.engaged.size, components.hudView(sim, false).boss]).toEqual([0, null]);

      // CONTROL: the same fight, a real death
      const d = inFight(id), dOld = d.him();
      die(d.r, DEATH_BEAT_S);
      let dead: ReturnType<Fight['world']> | null = null;
      step(d.r, { between: () => { wayBack(d.r, true); dead = d.world(); freshWorld(d, dOld); } });
      expect(after, 'field by field as after a death').toEqual(dead);
      const w = after as unknown as ReturnType<Fight['world']>;
      expect(w.enemies.length).toBeGreaterThan(0);
      console.log(`LAST ${name}: woken ${f.woken}, hurt to ${oldHp}, way back after ${(steps * FIXED_DT).toFixed(2)} s, ${openTells} announced marks open and ${shots} projectiles in the air then (${f.seen.tells} marks in the fight), ${w.enemies.length} enemies at their posts, he at ${w.place}, as after a death`);
    });
});

describe('a warning on the ground in the very step he is brought back', () => {
  for (const { id, name } of FORTS)
    it(`${name}: it is settled there and then, and never lights`, T, () => {
      // Breaks if: the way back leaves a boss's open mark to a boss who is gone (some of them clear theirs on `playerDied` alone, and nobody dies here).
      const f = inFight(id), { r, fort, him, strike, tells } = f, { player, sim } = r;
      let back = false, was: string[] = [], late = 0, k = 0;
      const settled = new Set<string>(), key = (e: { ownerId: number; tellId: number }): string => `${e.ownerId}:${e.tellId}`;
      sim.events.on('groundTellCancel', (e) => void (back && settled.add(key(e))));
      sim.events.on('groundTellEnd', (e) => void (back && settled.add(key(e))));
      sim.events.on('groundTellLit', (e) => { if (back && was.includes(key(e))) late++; });
      // (the Bandit King marks only the landing of his leap, and he leaps only at a player 4 to 11 m away: before him the player keeps his
      //  distance, running where the court leaves him the most room. Before the others he stands still)
      const keepAway = (): InputSpec => {
        const q = player.pos, b = him().pos, c = fort.courtyard;
        if (Math.hypot(q.x - b.x, q.z - b.z) > 8) return {};
        let yaw = 0, best = -Infinity;
        for (let i = 0; i < 16; i++) {
          const a = (i * Math.PI) / 8, x = q.x + 4 * Math.sin(a), z = q.z + 4 * Math.cos(a);
          const inside = x > c.min.x + 1.5 && x < c.max.x - 1.5 && z > c.min.z + 1.5 && z < c.max.z - 1.5;
          const d = Math.hypot(x - b.x, z - b.z) - (inside ? 0 : 100);
          if (d > best) [best, yaw] = [d, a];
        }
        return { yaw, down: ['forward'] };
      };
      const king = name.startsWith('The Bandit King');
      // the fight goes on, he is there with full hearts, until the boss opens one; every 10 s the boss is hurt some more (some open none before)
      for (; k < 180 / FIXED_DT && !tells.size; k++) {
        if (k % 600 === 599 && him().hp() > 0.4 * him().maxHp()) strike(0.2 * him().maxHp());
        step(r, { whole: true, ...(king ? { input: keepAway() } : {}) });
      }
      const old = him(), hp = `${old.hp().toFixed(0)}/${old.maxHp()}`;
      expect(tells.size, `${name}: a mark opens within 180 s (he has ${hp})`).toBeGreaterThan(0);
      // STAGED: the count is set three steps before its end, so that it ends while the warning still runs (none lasts 5 s)
      r.stones = stonesOn(player.pos);
      hid(player).stoneT = 5 - 3 * FIXED_DT;
      for (let n = 0; n < 10 && !back; n++) stepHeld(r, { whole: true, between: () => {
        if (!player.stuckInStone) return;
        was = [...tells];
        back = true;
        wayBack(r, false);
        freshWorld(f, old);
      } });
      expect(back, 'called for').toBe(true);
      expect(was.length, 'marks open in that step').toBeGreaterThan(0);
      expect(was.filter((q) => !settled.has(q)), 'marks left open').toEqual([]);
      for (let n = 0; n < FIVE_S; n++) step(r);
      expect(late, 'marks that lit after he was gone').toBe(0);
      console.log(`LAST mark, ${name}: opened after ${(k * FIXED_DT).toFixed(1)} s of fight, he at ${hp}; ${was.length} open in the step of the way back, all settled in it, none lit in the 5 s after`);
    });
});

// ------------------------------------------------------------------------------------------------ a small level
/** Flat ground and these solids (as in src/mechanics/player/insideNet.test.ts). */
const flat = (solids: Solid[], ground: (x: number, z: number) => number = () => 0) => (l: Level): void => {
  l.terrain = terrainFromFn(-60, -60, 0.5, 241, 241, ground);
  l.bounds = box3(-60, -60, -60, 60, 80, 60);
  l.rivers = [];
  l.zones = [];
  l.solids = solids;
  l.checkpoints = [];
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
};
/** He walks to (x, z), slowing down as he comes near, and stops. Returns the metres he walked. */
function walkTo(sim: Sim, p: Player, x: number, z: number, max = 600): number {
  let walked = 0;
  for (let k = 0; k < max; k++) {
    const dx = x - p.pos.x, dz = z - p.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.04) break;
    const x0 = p.pos.x, z0 = p.pos.z;
    sim.step(inp({ yaw: Math.atan2(dx, dz), down: ['forward'], move: { x: 0, y: Math.min(1, Math.max(0.15, d / 1.2)) } }), FIXED_DT);
    walked += Math.hypot(p.pos.x - x0, p.pos.z - z0);
  }
  for (let k = 0; k < 10; k++) sim.step(inp({}), FIXED_DT);
  return walked;
}
/** Walks to the spot and stands EXACTLY on it (the last centimetres are set). A string: why he could not stand there. */
function standAt(sim: Sim, p: Player, x: number, z: number): string | null {
  const walked = walkTo(sim, p, x, z);
  if (walked < 3) return `walked only ${walked.toFixed(2)} m, at ${at(p.pos)}`;
  if (Math.hypot(x - p.pos.x, z - p.pos.z) > 0.15) return `did not get there: at ${at(p.pos)}`;
  p.pos.x = x;
  p.pos.z = z;
  for (let k = 0; k < 2; k++) sim.step(inp({}), FIXED_DT);
  if (!p.body.grounded) return `not standing at ${at(p.pos)}`;
  if (!sim.physics.isFree(inner(p))) return `in a solid before anything appeared, at ${at(p.pos)}`;
  return null;
}

/** The game's own player, alone in this level, put at `v`. */
function rigPlayer(sim: Sim, v: Vec3): Player {
  const p = createPlayer({ spawn: { ...v }, yaw: 0 });
  sim.add(p);
  return p;
}
const START: Vec3 = { x: 0, y: 0, z: -20 };
/**
 * The game's own player on flat ground, walked 20 m from START to (0, 0), into a court that is then sealed: one ward of it stands 45 m away.
 * The seal is what keeps the net from START (never out of a sealed court); the last 9 m he walked lie inside.
 */
function inCourt(): Run {
  const level = makeTestLevel();
  flat([])(level);
  level.spawns.player = { ...START };
  level.spawns.playerYaw = 0;
  const court = box3(-30, -5, -12, 30, 30, 50);
  const fort: Fort = { id: 1, name: 'a court', bounds: court, courtyard: court, entrances: [], bossSpawnId: -1 };
  level.forts = [fort];
  const sim = new Sim(level), player = components.createPlayer(sim, level) as Player;
  for (let k = 0; k < 30; k++) sim.step(inp({}), FIXED_DT);
  expect(standAt(sim, player, 0, 0)).toBeNull();
  sim.physics.setDynamicSolids([S(9100, box3(-1, 0, 44, 1, 4, 46), { tag: 'ward', group: 1 })]);
  return bare(sim, player, START);
}
/** `n` steps in the stones: he is in them after each one, and the net has not moved him. */
function held(r: Run, n: number, input: InputSpec = {}): void {
  const n0 = r.player.unstuckReturns;
  for (let k = 0; k < n; k++) {
    stepHeld(r, { input });
    expect(r.player.unstuckReturns, `the net found him a place: ${at(r.player.pos)}. The stage is wrong`).toBe(n0);
    expect(inStone(r.sim, r.player), `out of the stones, at ${at(r.player.pos)}. The stage is wrong`).toBe(true);
  }
}

// ------------------------------------------------------------------------------------------------ 2. what he keeps
describe('what he has afterwards', () => {
  it('the hearts he had, never more, and no death; shurikens and charges full, as after a death', T, () => {
    // Breaks if: `keepHearts` is left out (his hearts are full), the way back goes through a death (`playerDied`), or it does not refill.
    for (const lost of ['one', 'all but one'] as const) {
      const r = inCourt(), p = r.player;
      let died = 0;
      r.sim.events.on('playerDied', () => died++);
      p.grantAbility('fire');
      const damage = lost === 'one' ? 1 : p.maxHp() - 1;
      p.receiveHit({ attackerId: 0, kind: 'heavy', damage, knockback: { x: 0, y: 0, z: 0 }, pos: { ...p.pos }, heavy: false }, ctxOf(r.sim));
      expect(p.hp(), 'hurt').toBe(p.maxHp() - damage);
      for (let k = 0; k < 60; k++) step(r);
      for (let n = 0; n < 3; n++) for (let k = 0; k < 40; k++) step(r, { input: { pressed: k === 0 ? ['ability2'] : [] } });
      for (let n = 0; n < 5; n++) for (let k = 0; k < 30; k++) step(r, { input: { pressed: k === 0 ? ['throw'] : [] } });
      r.stones = stonesOn(p.pos);
      held(r, FIVE_S - 6);
      for (let k = 0; k < 12 && !p.stuckInStone; k++) held(r, 1);
      expect(p.stuckInStone).toBe(true);
      const fire = () => p.hud().abilities!.find((a) => a.id === 'fire')!;
      const had = { hp: p.hp(), shurikens: p.hud().shuriken, fire: fire().charges! };
      expect(had.hp).toBe(p.maxHp() - damage);
      expect(had.shurikens, 'some are thrown').toBeLessThan(p.hud().shurikenMax);
      expect(had.fire, 'some are spent').toBeLessThan(fire().chargesMax!);
      wayBack(r, false);
      expect(p.hp(), 'exactly the hearts he had').toBe(had.hp);
      expect(p.hud().shuriken, 'shurikens').toBe(p.hud().shurikenMax);
      expect([fire().charges, fire().cooldown], 'fire').toEqual([fire().chargesMax, 0]);
      const now = `${p.hp()} of ${p.maxHp()} hearts, ${p.hud().shuriken} shurikens, ${fire().charges} charges`;
      for (let k = 0; k < 60; k++) step(r);
      expect([p.hp(), died], 'a second later').toEqual([had.hp, 0]);
      // CONTROL: a real death on the same run fills them. Only `keepHearts` makes the difference.
      die(r, DEATH_BEAT_S);
      wayBack(r, true);
      expect([p.hp(), died]).toEqual([p.maxHp(), 1]);
      console.log(`LAST hearts, ${lost} lost: he had ${had.hp} hearts, ${had.shurikens} shurikens, ${had.fire} charges; came back with ${now}; after a death ${p.hp()} hearts`);
    }
  });
});

// ------------------------------------------------------------------------------------------------ 3. known play
describe('it never comes near in known play', () => {
  /** The highest `stoneT` after any step from here on. */
  const watch = (r: Rig): (() => number) => {
    let top = 0;
    const raw = r.sim.step.bind(r.sim);
    r.sim.step = (input, dt) => {
      const ctx = raw(input, dt);
      top = Math.max(top, hid(r.p).stoneT);
      return ctx;
    };
    return () => top;
  };
  const go = (r: Rig, x: number, z: number): void => expect(walkTo(r.sim, r.p, x, z), 'walked in').toBeGreaterThanOrEqual(3);
  const thin = S(1, box3(-40, 0, 1, 40, 4, 1.2));
  const posts = [S(1, box3(-4, 0, -0.4, -2, 5, 1.4)), S(2, box3(2, 0, -0.4, 4, 5, 1.4))];
  /** The ground rises on both sides of the doorway: no level way out of the bar, only the net can help. */
  const hollow = (_x: number, z: number): number => 0.6 * Math.max(0, Math.abs(z - 0.5) - 0.25);
  /** He walks in, a bar 1 m deep turns solid on him, 5 s. (Staged: the game's gates wait until nobody is in the way.) */
  const shutOnHim = (r: Rig): void => {
    expect(standAt(r.sim, r.p, 0, -0.3 + (1.6 * 12) / 19)).toBeNull();
    r.sim.physics.setDynamicSolids([S(9000, box3(-2, 0, 0, 2, 4, 1), { material: 'wood', tag: 'gate', group: 1 })]);
    expect(inStone(r.sim, r.p), 'it shut on him').toBe(true);
    r.run(FIVE_S, {});
    expect(inStone(r.sim, r.p), 'and he is out').toBe(false);
  };
  /** Phase steps really taken over 5 s, one press every 0.75 s, the stick toward `yaw`. */
  const phaseSteps = (r: Rig, yaw: number): number => {
    let n = 0;
    r.sim.events.on('abilityUsed', (e) => { if (e.id === 'phase' && e.to) n++; });
    for (let k = 0; k < FIVE_S; k++) r.step({ yaw, down: ['forward'], pressed: k % 45 === 0 ? ['ability3'] : [] });
    return n;
  };
  interface Play { name: string; solids: Solid[]; from: Vec3; ground?: (x: number, z: number) => number; phase?: true; least?: number; play: (r: Rig) => void }
  const PLAYS: Play[] = [
    { name: 'a gate shuts on him in a doorway on flat ground', solids: posts, from: { x: 0, y: 0, z: -5 }, play: (r) => {
      shutOnHim(r);
      expect(r.p.unstuckReturns, 'physics let him out').toBe(0);
    } },
    // (`least`: here the count does run, for nearly the net's half second. It shows that the number printed is the real one)
    { name: 'a gate shuts on him in a doorway in a hollow', solids: posts, from: { x: 0, y: hollow(0, -5) + 0.2, z: -5 }, ground: hollow, least: 0.4, play: (r) => {
      shutOnHim(r);
      expect(r.p.unstuckReturns, 'the net fetched him').toBe(1);
    } },
    { name: 'a mantle', solids: [S(1, box3(-30, 0, 2, 30, 1.4, 6))], from: { x: 0, y: 0, z: -6 }, play: (r) => {
      go(r, 0, -2);
      let up = 0;
      for (let k = 0; k < 90; k++) {
        r.step({ down: ['forward', 'sprint'], pressed: k === 14 ? ['jump'] : [] });
        if (r.p.motor.mode === 'mantle') up++;
      }
      expect(up, 'steps in the mantle').toBeGreaterThan(0);
    } },
    { name: 'a ledge hang for 5 s', solids: [S(1, box3(-3, 0, 10, 3, 3, 11))], from: { x: 0, y: 0, z: 5 }, play: (r) => {
      go(r, 0, 9.3);
      r.step({ move: { x: 0, y: 0.3 }, down: ['jump'], pressed: ['jump'] });
      r.until(() => r.p.motor.mode === 'ledgeHang', { move: { x: 0, y: 0.3 }, down: ['jump'] }, 60);
      r.run(FIVE_S, {});
      expect(r.p.motor.mode).toBe('ledgeHang');
    } },
    { name: 'Phase steps along a thin wall', solids: [thin], from: { x: -25, y: 0, z: -3 }, phase: true, play: (r) => {
      go(r, -25, 0.6);
      expect(phaseSteps(r, Math.PI / 2), 'steps taken').toBeGreaterThan(0);
    } },
    { name: 'Phase steps against a thin wall', solids: [thin], from: { x: 0, y: 0, z: -6 }, phase: true, play: (r) => {
      go(r, 0, -2.5);
      expect(phaseSteps(r, 0), 'steps taken').toBeGreaterThan(0);
    } },
  ];
  for (const c of PLAYS)
    it(c.name, T, () => {
      // Breaks if: the count runs where his body is meant to pass through a solid, or goes on after he is free or has been fetched.
      const r = rig(c.from, { level: flat(c.solids, c.ground), combat: c.phase ? phaseKit() : undefined }), top = watch(r);
      let called = false;
      r.sim.events.onAny(() => { called ||= r.p.stuckInStone; });
      c.play(r);
      console.log(`LAST play, ${c.name}: the count reached ${top().toFixed(3)} s`);
      expect(top(), 'seconds counted').toBeLessThan(0.6);
      if (c.least !== undefined) expect(top(), 'it did run').toBeGreaterThan(c.least);
      expect(called || r.p.stuckInStone).toBe(false);
    });
});

// ------------------------------------------------------------------------------------------------ 4. the count
describe('the count', () => {
  const steps = (s: number): number => Math.round(s / FIXED_DT);
  const inTheStones = (): Run => {
    const r = inCourt();
    r.stones = stonesOn(r.player.pos);
    return r;
  };

  it('false at 4.9 s, true at 5.1 s', T, () => {
    // Breaks if: the limit is another, or the count starts late or runs at another pace.
    const r = inTheStones();
    held(r, steps(4.9));
    const early = [r.player.stuckInStone, hid(r.player).stoneT] as const;
    expect(early[0], 'at 4.9 s').toBe(false);
    held(r, steps(5.1) - steps(4.9));
    console.log(`LAST count: ${early[1].toFixed(3)} s ${early[0]}, ${hid(r.player).stoneT.toFixed(3)} s ${r.player.stuckInStone}`);
    expect(r.player.stuckInStone, 'at 5.1 s').toBe(true);
  });

  it('Phase at 3 s: it stands still while he is phased, then goes on from there', T, () => {
    // Breaks if: Phase zeroes the count (a press every few seconds would keep him in the stone for good), or the count runs on through it.
    const r = inTheStones(), p = r.player;
    p.grantAbility('phase');
    held(r, steps(3));
    const at3 = hid(p).stoneT;
    expect(at3).toBeCloseTo(3, 3);
    held(r, 1, { pressed: ['ability3'] });
    expect(p.stealth().phased, 'he is phased').toBe(true);
    let phased = 1;
    for (; phased < steps(20); phased++) {
      expect([hid(p).stoneT, p.stuckInStone], `phased for ${phased} steps`).toEqual([at3, false]);
      held(r, 1);
      if (!p.stealth().phased) break;
    }
    expect(phased, 'long enough to tell').toBeGreaterThan(steps(2.5));
    let more = 1; // (the step that ended it counts)
    for (; more < steps(5) && !p.stuckInStone; more++) held(r, 1);
    console.log(`LAST count, Phase at ${at3.toFixed(2)} s: stood still for ${(phased * FIXED_DT).toFixed(2)} s, called for ${(more * FIXED_DT).toFixed(2)} s after it`);
    expect(p.stuckInStone).toBe(true);
    expect(Math.abs(more - steps(2)), `${more} steps after it`).toBeLessThanOrEqual(2);
  });

  it('free for one step: from nought again', T, () => {
    // Breaks if: the count is of all the time he was ever in a solid.
    const r = inTheStones(), p = r.player;
    held(r, steps(3));
    const stones = r.stones;
    takeAway(r);
    hid(p).trail.length = 0;
    step(r);
    expect([inStone(r.sim, p), hid(p).stoneT], 'free').toEqual([false, 0]);
    r.stones = stones;
    held(r, steps(4.9));
    expect(p.stuckInStone, '4.9 s after that step').toBe(false);
    held(r, steps(5.1) - steps(4.9));
    expect(p.stuckInStone, '5.1 s after it').toBe(true);
    console.log(`LAST count, free for one step at 3 s: not called for 4.9 s after it, called for by ${hid(p).stoneT.toFixed(2)} s after it`);
  });

  it('a respawn: false in the same step', T, () => {
    // Breaks if: `respawn` leaves the count (main.ts would put him back again in every step).
    const r = inTheStones(), p = r.player;
    held(r, steps(5.1));
    expect(p.stuckInStone).toBe(true);
    p.respawn({ ...START }, ctxOf(r.sim));
    const now = [p.stuckInStone, hid(p).stoneT];
    expect(now).toEqual([false, 0]);
    takeAway(r);
    step(r);
    expect([p.stuckInStone, hid(p).stoneT]).toEqual([false, 0]);
    console.log(`LAST count, respawn: ${now[0]} in the same step`);
  });
});

// ------------------------------------------------------------------------------------------------ 5. the staged wedges
/** The first 60 of insideNet.test.ts `heapsThatHold` (the same random numbers): boxes round a spot out of which physics alone lets nobody. */
function heapsThatHold(want: number): { boxes: Solid[]; x: number; z: number }[] {
  let seed = 7, tried = 0;
  const rnd = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const out: { boxes: Solid[]; x: number; z: number }[] = [];
  while (tried < 600 && out.length < want) {
    const boxes: Solid[] = [], n = 2 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) {
      const cx = (rnd() - 0.5) * 3, cz = (rnd() - 0.5) * 3, hx = 0.2 + rnd() * 2.5, hz = 0.2 + rnd() * 2.5;
      boxes.push(S(100 + i, box3(cx - hx, -1, cz - hz, cx + hx, 3, cz + hz)));
    }
    const x = (rnd() - 0.5) * 3, z = (rnd() - 0.5) * 3, b = { pos: { x, y: 0.001, z }, vel: { x: 0, y: 0, z: 0 }, radius: 0.35, height: 1.7 };
    if (boxes.filter((q) => boxesOverlap(q.box, bodyBox(b))).length < 2) continue;
    tried++;
    const w = rig({ x: 9, y: 0, z: 0 }, { settle: 0, level: flat(boxes) }).sim.physics;
    let free = false;
    for (let k = 0; k < 480 && !free; k++) {
      const a = (Math.floor(k / 60) * Math.PI) / 4;
      Object.assign(b.vel, { x: Math.sin(a) * 9, y: -1, z: Math.cos(a) * 9 });
      w.moveAndCollide(b, FIXED_DT, { wasGrounded: true });
      free = w.isFree(bodyBox(b));
    }
    if (!free) out.push({ boxes, x, z });
  }
  return out;
}

describe('the wedges the net leaves in the stone', () => {
  // (`door`, as in the net's own rows: a ward overlaps him as well, standing across the court's edge, of this fort or of another)
  for (const door of ['none', 'of this fort', 'of another fort'] as const) it(`heaps on the edge of a sealed court, no walked ground, a door in it: ${door}: each ends after 5 s, where a death would put him`, T, () => {
    // Breaks if: anything but freedom zeroes the count (a failed search of the net, say), or the way back puts him anywhere else.
    const bad: string[] = [], SPAWN: Vec3 = { x: 9, y: 0, z: 0 };
    let cases = 0, fetched = 0, free = 0, wedged = 0, latest = 0, first = Infinity;
    for (const h of heapsThatHold(door === 'none' ? 60 : 30))
      for (const [ax, sg] of [['x', 1], ['x', -1], ['z', 1], ['z', -1]] as ['x' | 'z', number][])
        for (const inside of [true, false]) {
          const g = rig(SPAWN, { level: flat([]) }), p = g.p, what = `${h.x.toFixed(2)}, ${h.z.toFixed(2)}, the court ${sg > 0 ? '+' : '-'}${ax}, he ${inside ? 'in' : 'out of'} it`;
          if (standAt(g.sim, p, h.x, h.z)) continue;
          // the court: 50 m on one side of a line 12 cm from his middle; its ward stands at the far end, nowhere near him
          const edge = p.pos[ax] - sg * (inside ? 0.12 : -0.12), lo = { x: -50, y: -5, z: -50 }, hi = { x: 50, y: 30, z: 50 };
          if (sg > 0) lo[ax] = edge; else hi[ax] = edge;
          const court = box3(lo.x, lo.y, lo.z, hi.x, hi.y, hi.z), far = { x: 45, z: 45 };
          far[ax] = sg * 45;
          const other = box3(200, -5, 200, 220, 30, 220);
          g.sim.level.forts = [
            { id: 1, name: 'a court', bounds: court, courtyard: court, entrances: [], bossSpawnId: -1, wards: [], seal: [] },
            { id: 2, name: 'another', bounds: other, courtyard: other, entrances: [], bossSpawnId: -1, wards: [], seal: [] },
          ];
          const l = ax === 'x' ? 'z' : 'x', wl = { x: 0, y: 0, z: 0 }, wh = { x: 0, y: 4, z: 0 };
          wl[l] = p.pos[l] + 0.05; wh[l] = p.pos[l] + 0.45; wl[ax] = p.pos[ax] - 3; wh[ax] = p.pos[ax] + 3;
          const on = door === 'none' ? [] : [S(9101, box3(wl.x, 0, wl.z, wh.x, 4, wh.z), { tag: 'ward', group: door === 'of this fort' ? 1 : 2 })];
          g.sim.physics.setDynamicSolids([S(9100, box3(far.x - 1, 0, far.z - 1, far.x + 1, 4, far.z + 1), { tag: 'ward', group: 1 }), ...on]);
          hid(p).trail.length = 0;
          const ph = g.sim.physics as unknown as { insert(q: Solid): void };
          for (const q of h.boxes) ph.insert(q);
          cases++;
          let k = 0;
          const one = (): void => { g.step({}); hid(p).trail.length = 0; k++; };
          while (k < 40 && !p.unstuckReturns) one();
          if (p.unstuckReturns) { fetched++; continue; }
          if (!inStone(g.sim, p)) { free++; continue; }
          wedged++;
          while (k < FIVE_S + 40 && !p.stuckInStone && !p.unstuckReturns) one();
          if (!p.stuckInStone) { bad.push(`${what}: not called for in ${k} steps, ${p.unstuckReturns} fetched, at ${at(p.pos)}`); continue; }
          latest = Math.max(latest, k);
          first = Math.min(first, k);
          // (the heap stays: it is part of this level, and he must come free of it all the same)
          const r = bare(g.sim, p, SPAWN), hp = p.hp();
          wayBack(r, false);
          const place = { ...p.pos };
          if (p.stuckInStone || inStone(g.sim, p)) bad.push(`${what}: still in a solid, at ${at(place)}`);
          if (p.hp() !== hp) bad.push(`${what}: hearts ${hp} -> ${p.hp()}`);
          die(r, 0); // (the rig's player gets up by himself after a beat: straight on)
          wayBack(r, true);
          if (Math.hypot(place.x - p.pos.x, place.y - p.pos.y, place.z - p.pos.z) > 1e-6) bad.push(`${what}: at ${at(place)}, after a death at ${at(p.pos)}`);
        }
    // (212 of 480 when this was written; the number is the net's, and it may get better)
    console.log(`LAST wedges, a door in it: ${door}: ${wedged} of ${cases} left in the stone (${fetched} fetched, ${free} let out by physics); called for after ${(first * FIXED_DT).toFixed(2)} to ${(latest * FIXED_DT).toFixed(2)} s; ${bad.length} bad`);
    expect(bad).toEqual([]);
    expect(wedged, 'wedges to end').toBeGreaterThan(0);
    expect(first, 'steps, the earliest').toBeGreaterThanOrEqual(FIVE_S - 1);
  });
});

// ------------------------------------------------------------------------------------------------ 6. with ground he walked
describe('he drinks at a well', () => {
  it('every well of the level, from every side he can stand at: he stands there with V held for 3 s, and neither the net nor the count moves', T, () => {
    // Breaks if: his body stands more than 2 cm in a well or its curb while he drinks. (Drinking itself moves him nowhere: `HeartBattles.drink` asks him to stand still.)
    const level = structuredClone(BUILT) as Level;
    level.spawns.enemies = [];
    const wells = level.solids.filter((q) => q.tag === 'well');
    let sides = 0, top = 0, nearest = Infinity;
    for (const w of wells) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const b = w.box, m = { x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2 }, d = Math.max(b.max.x - b.min.x, b.max.z - b.min.z) / 2 + 1.5;
      const sim = new Sim(level), v = { x: m.x + dx * d, y: 0, z: m.z + dz * d };
      v.y = sim.physics.groundHeight(v.x, v.z, b.min.y + 2).y + 0.01;
      if (!sim.physics.isFree(box3(v.x - 0.35, v.y, v.z - 0.35, v.x + 0.35, v.y + 1.7, v.z + 0.35))) continue;
      const p = rigPlayer(sim, v);
      for (let k = 0; k < 300; k++) {
        const yaw = Math.atan2(m.x - p.pos.x, m.z - p.pos.z);
        sim.step(inp(k < 120 ? { yaw, down: ['forward'] } : { yaw, down: ['drink'], pressed: k === 120 ? ['drink'] : [] }), FIXED_DT);
        top = Math.max(top, hid(p).stoneT);
      }
      sides++;
      nearest = Math.min(nearest, Math.hypot(Math.max(b.min.x - p.pos.x, 0, p.pos.x - b.max.x), Math.max(b.min.z - p.pos.z, 0, p.pos.z - b.max.z)));
      expect([p.unstuckReturns, p.stuckInStone], `the well at ${m.x.toFixed(1)}, ${m.z.toFixed(1)} from ${dx}, ${dz}: he is at ${at(p.pos)}`).toEqual([0, false]);
    }
    console.log(`LAST wells: ${wells.length} wells, ${sides} sides, V held 3 s at each; the count reached ${top.toFixed(3)} s; he stood as near as ${nearest.toFixed(2)} m`);
    expect(sides).toBeGreaterThan(wells.length);
    expect(top).toBe(0);
  });
});

describe('main.ts, as it is written (it starts the whole game, so no row can run it)', () => {
  it('the last resort takes the very way back a death takes, in the same place of the step, and only the hearts are put back', () => {
    // Breaks if: someone gives the last resort a way back of its own, forgets the hearts, or asks for it before the step or after the gates.
    const only = (what: string): number => { expect(mainText.split(what).length - 1, what).toBe(1); return mainText.indexOf(what); };
    const way = 'comeBack({ due: pointDue, gates: () => barred?.step(), point: takePoint, rewind: () => resumeAfterDeath(si) })';
    expect(mainText.split(way).length - 1, 'one for a death, one for the last resort, word for word').toBe(2);
    const from = only('function freeFromStone('), body = mainText.slice(from, mainText.indexOf('\n}', from));
    const order = ['const hp = player.hp();', way, 'player.keepHearts?.(hp);', 'toast('].map((q) => body.indexOf(q));
    expect(order.every((q) => q > 0), `all four steps: ${order}`).toBe(true);
    expect([...order].sort((a, b) => a - b), 'hearts read, the way back, hearts put back, the line').toEqual(order);
    const death = only(`if (run.takeResume()) ${way};`), ask = only('else if (!runEnded && player.stuckInStone) freeFromStone(si);');
    expect(mainText.slice(death, ask).split('\n').length, 'the line right after the death\'s').toBe(2);
    expect(only('sim.step(si, stepDt)')).toBeLessThan(death);
    expect(mainText.slice(ask).indexOf('gates.step();'), 'before the gates').toBeGreaterThan(0);
  });
});

describe('with walked ground behind him it is the net that fetches him', () => {
  const KEYS: [string, (k: number) => InputSpec][] = [
    ['no key', () => ({})],
    ...(['forward', 'back', 'left', 'right'] as Action[]).map((a): [string, (k: number) => InputSpec] => [`${a} held`, () => ({ down: [a] })]),
    ['jump and dodge every half second', (k) => ({ pressed: k % 30 === 0 ? ['jump', 'dodge'] : [] })],
  ];
  for (const [name, input] of KEYS)
    it(name, T, () => {
      // Breaks if: a key keeps the net from him, or its return does not end the count. The same stones and court as in "the count": there he
      // stays in them for 5 s, and only the walked ground is different.
      const r = inCourt(), p = r.player;
      expect(hid(p).trail.length, 'poses he walked').toBeGreaterThan(3);
      r.stones = stonesOn(p.pos);
      hold(r);
      expect(inStone(r.sim, p), 'in the stones').toBe(true);
      let top = 0, called = false, fetchedAt = 0;
      for (let k = 0; k < Math.round(8 / FIXED_DT); k++) {
        step(r, { input: input(k) });
        top = Math.max(top, hid(p).stoneT);
        called ||= p.stuckInStone;
        if (!fetchedAt && p.unstuckReturns) fetchedAt = k + 1;
      }
      console.log(`LAST walked ground, ${name}: fetched after ${(fetchedAt * FIXED_DT).toFixed(2)} s, ${p.unstuckReturns} returns in 8 s, the count reached ${top.toFixed(3)} s, he is at ${at(p.pos)}`);
      expect(p.unstuckReturns, 'fetched by the net').toBeGreaterThan(0);
      expect(called, 'never called for').toBe(false);
      expect(top, 'seconds counted').toBeLessThan(0.6);
      expect(inStone(r.sim, p), 'free at the end').toBe(false);
    });
});
