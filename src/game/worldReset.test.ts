// The user: "When you die, all enemies that were killed since the previous shrine should reset." The real player, enemies, gates
// and caches in the game's order (main.ts). Every row looks at the world after a death AND after a reload: they must be the same.
import { describe, expect, it } from 'vitest';
import { BarredGates, LIFT_CLEAR_S } from '../core/barredGates';
import type { Action, Actor, BarredGate, EnemySpawn, GameEvents, Level, SimContext } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput, scriptedInput } from '../core/input';
import { box3, type Vec3 } from '../core/math';
import { Sim } from '../core/sim';
import { terrainFromFn } from '../core/terrain';
import { forgetSquads, prepareNav } from '../mechanics/enemies';
import { forgetWhites } from '../mechanics/phantom';
import type { Player } from '../mechanics/player';
import { fireField } from '../mechanics/shared/fire';
import { REWARD } from '../mechanics/shared/tuning';
import { buildJourney } from '../world';
import { GateKeepers, HIDDEN_S } from './gateKeepers';
import { Pickups } from './pickups';
import { RunTracker } from './run';
import { components } from './registry';
import { ShrineTracker, dropInFlightProjectiles, resolveResumePose, resumePlayer, resumePoint, resumePointsOf, searchReturnPose } from './resume';
import { applySaveToLevel, fortGroups, heldBattles, parseSave, serializeSave, type RunSave } from './runSave';
import { comeBack, pointOf, resetWorld, takeWorldPoint, type WorldPoint } from './worldReset';

const v = (x: number, z: number): Vec3 => ({ x, y: 0, z });
const SPAWN = v(0, -100), SHRINE = v(0, -80), CACHE = v(12, -80), ROAD = v(-60, -60);
/** Three keepers in their camps; the gate at z 50. */
const KEEPERS: BarredGate = { id: 7, bar: [box3(-2, 0, 50, 2, 4, 50.5)], court: box3(-90, -0.5, -40, 90, 3, 50), groups: [40, 41, 42], keepers: true };
/** An ordinary court, as in the palace; the gate at z 100. */
const COURT: BarredGate = { id: 8, bar: [box3(-2, 0, 100, 2, 4, 100.5)], court: box3(-20, -0.5, 60, 20, 3, 100), groups: [50] };
const foe = (id: number, groupId: number, at: Vec3, extra: Partial<EnemySpawn> = {}): EnemySpawn => ({ id, kind: 'ninja', pos: { ...at }, yaw: 0, groupId, ...extra });
const makeLevel = (): Level =>
  ({
    terrain: terrainFromFn(-150, -150, 2, 151, 151, () => 0),
    solids: [], zones: [], rivers: [], decor: [], forts: [],
    pickups: [{ id: 5, pos: { ...CACHE }, kind: 'pip' }],
    checkpoints: [{ id: 1, pos: { ...SHRINE }, shrine: true, yaw: 0, name: 'Test shrine' }],
    bounds: box3(-150, -20, -150, 150, 60, 150),
    spawns: {
      player: { ...SPAWN }, playerYaw: 0,
      enemies: [
        foe(201, 20, v(60, -100)), foe(202, 20, v(63, -100)),
        foe(101, 40, v(80, 0)), foe(102, 41, v(-80, 0)), foe(103, 42, v(0, 20)),
        foe(301, 50, v(-10, 80)), foe(302, 50, v(10, 80)),
        foe(401, 60, v(-57, -57), { ambush: { at: { ...ROAD }, radius: 3 } }), foe(402, 60, v(-63, -57), { ambush: { at: { ...ROAD }, radius: 3 } }),
      ],
    },
    barredGates: [KEEPERS, COURT],
  }) as unknown as Level;

type Lurker = Actor & { inAmbush?(): boolean };
function page(saved: RunSave | null = null, level = makeLevel()) {
  const sim = new Sim(level);
  const barred = new BarredGates(sim, { opened: saved ? (saved.opened ?? []) : undefined, warn: () => undefined, error: () => undefined });
  const groups = fortGroups(level), beaten = new Set<number>(), runSpawn = { pos: { ...level.spawns.player }, yaw: 0 };
  const shrines = new ShrineTracker(resumePointsOf(level), sim.physics);
  if (saved) {
    applySaveToLevel(level, saved);
    shrines.restore(saved.shrine, saved.shrines, saved.beaten);
    level.spawns.player = resolveResumePose(sim.physics, resumePoint(level, shrines.last, runSpawn), null, runSpawn.pos).pos;
  }
  const player = components.createPlayer(sim, level) as Player;
  const pickups = Pickups.of(level);
  components.spawnEnemies(sim, level);
  prepareNav(sim.physics);
  const spawns = level.spawns.enemies.map((e) => ({ ...e }));
  const keepers = new GateKeepers(barred.facts(), () => sim.actors, sim.physics, saved?.reached);
  if (saved) barred.restore();
  let point: WorldPoint = { ...pointOf(saved), opened: barred.openedIds() }, due = false;
  const killed = new Set<number>(point.killed), spent = new Set<number>(point.spent);
  sim.events.on('hit', (e) => void (e.killed && e.targetId !== player.id && killed.add(e.targetId)));
  sim.events.on('pickup', (e) => spent.add(e.id));
  const ctx = (): SimContext => sim.context(emptyInput(), FIXED_DT);
  const take = () => { point = takeWorldPoint(sim.actors, [...killed, ...keepers.fallenIds()], groups, beaten, barred.openedIds(), spent); };
  let fallen: number[] = []; // (held under the world, alive)
  const hold = () => { for (const id of fallen) Object.assign(enemy(id)!.pos, { x: 0, y: -15, z: 80 }); };
  const run = (seconds = FIXED_DT) => {
    for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) {
      sim.step(emptyInput(), FIXED_DT);
      hold();
      pickups.step(player, sim.events);
      if (shrines.step({ pos: player.pos, alive: player.alive(), grounded: player.view().grounded }, false)) due = true;
      barred.step();
      keepers.step({ pos: player.pos, alive: player.alive() }, FIXED_DT);
      if (due) take();
      due = false;
    }
  };
  const go = (p: Vec3) => { player.teleport(p, ctx(), 0); run(); };
  const strike = (a: Actor, damage: number) => void a.receiveHit({ attackerId: player.id, kind: 'heavy', damage, knockback: { x: 0, y: 0, z: 0 }, pos: { ...a.pos }, heavy: true }, ctx());
  const enemy = (id: number) => sim.actors.find((a) => a.id === id) as Lurker | undefined;
  const kill = (...ids: number[]) => { for (const id of ids) strike(enemy(id)!, 9999); };
  const rewind = () => {
    fallen = [];
    const back = resetWorld<SimContext, Actor>(sim, point, spawns, groups, beaten, [], ctx(), {
      forget: () => { forgetSquads(sim.physics); forgetWhites(sim.physics); dropInFlightProjectiles(sim); fireField(sim.physics).clear(ctx()); keepers.forget(); },
      shut: (o) => barred.reset(o),
      refill: (s) => pickups.reset(s),
      spawn: (s) => components.spawnSome(sim, level, s),
      settle: () => barred.restore(),
    });
    components.forgetKills(back);
    killed.clear(); spent.clear();
    for (const id of point.killed) killed.add(id);
    for (const id of point.spent) spent.add(id);
    const pose = resolveResumePose(sim.physics, resumePoint(level, shrines.last, runSpawn), null, runSpawn.pos);
    resumePlayer(player, pose.pos, ctx());
    return back;
  };
  let took = 0;
  const die = () => {
    for (let i = 0; i < 300 && player.alive(); i++) { strike(player, 9999); run(); }
    expect(player.alive()).toBe(false);
    run(2.2);
    const t = performance.now(), back = rewind();
    took = performance.now() - t;
    return back;
  };
  /** One step in which a save point is reached (a boss falls): he plays on, or it is the step in which he comes back. */
  const pointStep = (back: boolean) => {
    due = true;
    if (!back) return run();
    sim.step(emptyInput(), FIXED_DT);
    hold();
    comeBack({ due, gates: () => barred.step(), point: take, rewind });
    due = false;
  };
  const save = (): RunSave =>
    parseSave(serializeSave({ v: 1, level: 'ascent', seed: 3, shrine: shrines.last, shrines: shrines.reached(), pose: null, time: 10, kills: 0, deaths: 0, bosses: 0, beaten: [], rung: [], abilities: [],
      killed: [...point.killed], counted: [], spent: [...point.spent], opened: [...point.opened], ...(keepers.reachedIds().length ? { reached: keepers.reachedIds() } : {}), savedAt: 0 }), { level: 'ascent', seed: 3 })!;
  /** Everything a rewind is about, as it stands now. */
  const world = () => ({
    enemies: sim.actors.filter((a) => a.faction === 'enemy').sort((a, b) => a.id - b.id)
      .map((a: Lurker) => `${a.id} at ${a.pos.x.toFixed(2)},${a.pos.y.toFixed(2)},${a.pos.z.toFixed(2)} hp ${a.hp()} ${a.awareness()}${a.inAmbush?.() ? ' hidden' : ''}`),
    open: barred.openedIds(),
    caches: (level.pickups ?? []).filter((p) => !pickups.isSpent(p.id)).map((p) => p.id),
    him: [player.pos.x.toFixed(1), player.pos.z.toFixed(1), player.hp()],
  });
  const living = () => sim.actors.filter((a) => a.faction === 'enemy' && a.hp() > 0).map((a) => a.id).sort((a, b) => a - b);
  return { pointStep, drop: (...ids: number[]) => { fallen = ids; }, sim, level, barred, player, pickups, keepers, run, go, kill, strike, enemy, die, rewind, save, world, living, took: () => took };
}
type Page = ReturnType<typeof page>;
const ALL = [101, 102, 103, 201, 202, 301, 302, 401, 402];
const LIFT = LIFT_CLEAR_S + 0.1;

/** At the shrine; then `after` happens; then he dies, and in another life the page is reloaded instead. */
function bothWays(before: (p: Page) => void, after: (p: Page) => void) {
  const p = page();
  before(p);
  p.go(SHRINE);
  p.run(0.5);
  after(p);
  const reloaded = page(p.save());
  p.die();
  expect(p.world(), 'a death and a reload lead to the same world').toEqual(reloaded.world());
  for (const q of [p, reloaded]) q.run(3); // and nothing about it was only on the surface
  expect([p.living(), p.world().open]).toEqual([reloaded.living(), reloaded.world().open]);
  return p;
}
const nothing = () => undefined;

describe('a death takes the world back to the last save point, exactly as a reload does', () => {
  it('an ordinary group killed since the shrine stands at its posts again; one killed before it stays dead', { timeout: 120_000 }, () => {
    expect(bothWays(nothing, (p) => { p.kill(201, 202); p.run(1); }).living()).toEqual(ALL);
    expect(bothWays((p) => { p.kill(201); p.run(1); }, (p) => { p.kill(202); p.run(1); }).living()).toEqual(ALL.filter((id) => id !== 201));
  });

  it('a wounded one who had chased him is back at his post, whole and unaware', { timeout: 120_000 }, () => {
    const p = bothWays(nothing, (q) => { q.go(v(60, -90)); q.strike(q.enemy(201)!, 1); q.run(3); expect(q.enemy(201)!.awareness()).toBe('alert'); });
    expect([p.enemy(201)!.hp(), p.enemy(201)!.awareness()]).toEqual([p.enemy(201)!.maxHp(), 'unaware']);
  });

  it('one of three keepers down: all three hold the gate again, and he still knows of it', { timeout: 120_000 }, () => {
    const p = bothWays(nothing, (q) => { q.go(v(0, 45)); q.run(0.2); q.kill(101); q.run(1); expect(q.keepers.view([])).toMatchObject({ fallen: 1, total: 3 }); });
    expect([p.barred.isOpen(7), p.keepers.reachedIds()]).toEqual([false, [7]]);
    p.go(v(0, 45));
    expect(p.keepers.view([])).toMatchObject({ fallen: 0, total: 3 });
  });

  it('all three down and the gate open: it is shut, with all three alive', { timeout: 120_000 }, () => {
    const p = bothWays(nothing, (q) => { q.kill(101, 102, 103); q.run(LIFT); expect(q.barred.isOpen(7)).toBe(true); });
    expect([p.barred.isOpen(7), p.living()]).toEqual([false, ALL]);
    p.kill(101, 102, 103);
    p.run(LIFT);
    expect(p.barred.isOpen(7)).toBe(true); // and it lifts anew
  });

  it('open when he reached the point, or all down a moment before the lift: open afterwards, and nobody of it back', { timeout: 120_000 }, () => {
    for (const wait of [LIFT, 0.2]) {
      const p = bothWays((q) => { q.kill(101, 102, 103); q.run(wait); }, nothing);
      expect([p.barred.isOpen(7), p.living()]).toEqual([true, ALL.filter((id) => id > 103)]);
    }
  });

  it('a court cleared and its gate open, the next shrine not reached: shut, with the court full', { timeout: 120_000 }, () => {
    const p = bothWays(nothing, (q) => { q.kill(301, 302); q.run(LIFT); expect(q.barred.isOpen(8)).toBe(true); });
    expect([p.barred.isOpen(8), p.living()]).toEqual([false, ALL]);
  });

  it('the line at a court’s gate after a death: the right number from the first step, never "0 left"', { timeout: 120_000 }, () => {
    const p = page();
    const line = () => { const l = p.keepers.view([]); return l && [l.gateId, l.says, l.open]; };
    p.go(SHRINE);
    p.go(v(0, 90));
    expect(line()).toEqual([8, { kind: 'all', left: 2 }, false]);
    p.kill(301, 302);
    p.run(LIFT);
    expect(line()).toEqual([8, { kind: 'all', left: 0 }, true]);
    p.die();
    expect(line()).toBeNull(); // (before anybody has been counted, and he is at the shrine)
    p.go(v(0, 90));
    expect(line()).toEqual([8, { kind: 'all', left: 2 }, false]);
  });

  it('a boss falls in the very step in which he comes back, and a gate’s lift is due in it: it lifts first, as for a reload (Sol)', { timeout: 120_000 }, () => {
    // (the court's two have fallen through the world, alive: only the gate itself knows that it is open)
    const start = () => {
      const p = page();
      p.go(SHRINE);
      for (let i = 0; i < 300 && p.player.alive(); i++) { p.strike(p.player, 9999); p.run(); }
      p.drop(301, 302);
      return p;
    };
    const probe = start();
    let steps = 0;
    while (!probe.barred.isOpen(8) && steps < 900) { probe.run(); steps++; }
    expect(steps).toBeGreaterThan(30);
    expect(steps).toBeLessThan(900);
    expect([301, 302].map((id) => probe.enemy(id)!.hp() > 0)).toEqual([true, true]);
    const upTo = () => { const p = start(); for (let i = 0; i < steps - 1; i++) p.run(); expect(p.barred.isOpen(8)).toBe(false); return p; };
    const died = upTo(), lived = upTo();
    died.pointStep(true);
    lived.pointStep(false);
    const reloaded = page(lived.save());
    expect(reloaded.barred.openedIds()).toEqual([8]);
    expect(died.world()).toEqual(reloaded.world());
    for (const p of [died, reloaded]) p.run(3);
    expect(died.world().open).toEqual(reloaded.world().open);
  });

  it('a court’s last one, in hiding: after a death he has his ten seconds again, as after a reload; the gate stays known (Sol)', { timeout: 120_000 }, () => {
    const hidden = () => {
      const l = makeLevel();
      Object.assign(l.spawns.enemies.find((e) => e.id === 302)!, { pos: v(-15, 65), ambush: { at: v(-15, 62), radius: 2 } });
      return l;
    };
    const p = page(null, hidden());
    const marks = (q: Page) => { const l = q.keepers.view([]); return l && [l.says, l.living.map((m) => m.id), q.enemy(302)!.inAmbush!()]; };
    const ONE = { kind: 'all', left: 1 };
    p.kill(301);
    p.go(SHRINE);
    p.go(v(0, 90));
    p.run(HIDDEN_S - 1.5);
    expect(marks(p)).toEqual([ONE, [], true]);
    p.die();
    expect(p.keepers.reachedIds()).toEqual([8]);
    const reloaded = page(p.save(), hidden());
    for (const q of [p, reloaded]) {
      q.go(v(0, 90));
      q.run(HIDDEN_S - 1.5);
      expect(marks(q)).toEqual([ONE, [], true]);
      q.run(2);
      expect(marks(q)).toEqual([ONE, [302], true]);
    }
  });

  it('one who can see the save point notices him as soon after a death as after a reload', { timeout: 120_000 }, () => {
    const watched = (): Level => { // (one man, 14 m off, facing it)
      const l = makeLevel();
      l.barredGates = [];
      l.spawns.enemies = [foe(601, 70, v(8, -68), { yaw: Math.PI })];
      return l;
    };
    const p = page(null, watched());
    p.go(SHRINE);
    p.run(3);
    expect(p.enemy(601)!.awareness(), 'he has seen him').not.toBe('unaware');
    const q = page(p.save(), watched());
    p.die();
    const noticed = (w: Page): number => {
      for (let i = 0; i < 600; i++) { if (w.enemy(601)!.awareness() !== 'unaware') return i * FIXED_DT; w.run(); }
      return Infinity;
    };
    const [death, reload] = [noticed(p), noticed(q)];
    console.log(`[seen] noticed ${death.toFixed(2)} s after a death, ${reload.toFixed(2)} s after a reload`);
    expect(death).toBeGreaterThan(0.2); // (unaware at first, as at a load)
    expect(Math.abs(death - reload)).toBeLessThan(0.25);
  });

  it('an ink cache used since is back; one used before is not', { timeout: 120_000 }, () => {
    const drink = (q: Page) => { q.run(1); q.strike(q.player, 1); q.go(CACHE); q.run(0.1); expect(q.pickups.isSpent(5)).toBe(true); };
    expect(bothWays(nothing, drink).world().caches).toEqual([5]);
    expect(bothWays(drink, nothing).world().caches).toEqual([]);
  });

  it('a sprung ambush, one of them dead: both lie hidden again, and it springs again', { timeout: 120_000 }, () => {
    const hidden = (q: Page) => [401, 402].map((id) => q.enemy(id)!.inAmbush!());
    const spring = (q: Page) => { q.go(ROAD); q.run(2); expect(hidden(q)).toEqual([false, false]); };
    const p = bothWays(nothing, (q) => { spring(q); q.kill(402); q.run(0.5); });
    expect(hidden(p)).toEqual([true, true]);
    spring(p);
  });

  it('a throw that missed beside a guard a moment before the rewind wakes nobody after it', { timeout: 120_000 }, () => {
    const p = page();
    p.go(SHRINE);
    let on = false;
    p.sim.events.on('worldReset', () => (on = true));
    const missed = () => { // (as the real throw reports it: the launch, then the wall)
      p.sim.events.emit('throw', { projectileId: 9001, ownerId: p.player.id, pos: v(50, -100), vel: v(20, 0), kind: 'shuriken' } as unknown as GameEvents['throw']);
      p.sim.events.emit('projectileImpact', { projectileId: 9001, pos: v(59, -100), onEntity: false } as unknown as GameEvents['projectileImpact']);
    };
    missed();
    p.run(0.2);
    expect(p.enemy(201)!.awareness(), 'he hears such a throw').not.toBe('unaware');
    for (let i = 0; i < 300 && p.player.alive(); i++) { p.strike(p.player, 9999); p.run(); }
    p.run(2.2);
    missed(); // in the very last moment before it
    p.rewind();
    expect(on).toBe(true);
    for (let i = 0; i < 60; i++) { p.run(); expect(p.enemy(201)!.awareness()).toBe('unaware'); }
  });

  it('a stealth kill on one who came back heals him again; on one who is dead from before the shrine there is nobody to kill', { timeout: 120_000 }, () => {
    const p = page();
    const heals: GameEvents['heal'][] = [];
    p.sim.events.on('heal', (e) => heals.push(e));
    const stealthKill = () => {
      p.run(1.5);
      p.strike(p.player, 2);
      p.run(1.5);
      p.go(v(60, -101.8)); // behind 201, who looks the other way
      const held = (n: number, pressed: Action[] = []) => { for (let i = 0; i < n; i++) p.sim.step(scriptedInput(['sneak'], pressed), FIXED_DT); };
      held(15);
      held(1, ['attack']);
      held(120);
      expect(p.enemy(201)!.hp()).toBe(0);
    };
    p.go(SHRINE);
    stealthKill();
    p.die();
    stealthKill();
    expect(heals.filter((e) => e.source === 'assassination')).toEqual([{ amount: REWARD.stealth.heal[0], source: 'assassination' }, { amount: REWARD.stealth.heal[0], source: 'assassination' }]);
  });

  it('before the first shrine: back to the start of the run', { timeout: 120_000 }, () => {
    const p = page();
    p.kill(201, 101, 102, 103);
    p.run(LIFT);
    p.die();
    expect([p.living(), p.world().open, p.world().him.slice(0, 2)]).toEqual([ALL, [], ['0.0', '-100.0']]);
  });

  it('one who falls in the very step in which the shrine is reached stays dead', { timeout: 120_000 }, () => {
    const p = page();
    p.kill(201);
    p.go(SHRINE); // (one step: the blow and the reach)
    p.kill(202);
    p.die();
    expect(p.living()).toEqual(ALL.filter((id) => id !== 201));
  });

  it('a shrine he had reached already saves nothing again', { timeout: 120_000 }, () => {
    const p = bothWays(nothing, (q) => { q.kill(201); q.go(v(0, -60)); q.run(0.5); q.go(SHRINE); q.run(0.5); });
    expect(p.living()).toEqual(ALL);
  });

  it('no gate shuts on his body: he fell in the open gateway, and is at the shrine before the next step', { timeout: 120_000 }, () => {
    const p = page();
    p.go(SHRINE);
    p.kill(101, 102, 103);
    p.run(LIFT);
    p.go(v(0, 50.25));
    p.die();
    expect(p.barred.isOpen(7)).toBe(false);
    const clear = () => {
      const b = p.player.bounds(), g = KEEPERS.bar[0];
      return b.max.x <= g.min.x || b.min.x >= g.max.x || b.max.z <= g.min.z || b.min.z >= g.max.z;
    };
    expect(clear()).toBe(true);
    p.run(1);
    expect([clear(), p.player.alive(), Math.hypot(p.player.pos.x - SHRINE.x, p.player.pos.z - SHRINE.z) < 0.5]).toEqual([true, true, true]);
  });

  it('worldReset: once, between the old enemies and the new, before playerRespawn; also with nothing to put back', { timeout: 120_000 }, () => {
    const p = page();
    const seen: unknown[] = [];
    p.sim.events.on('worldReset', (e: GameEvents['worldReset']) => seen.push([e, p.sim.actors.filter((a) => a.faction === 'enemy').length]));
    p.sim.events.on('playerRespawn', () => seen.push(['respawn', p.living().length]));
    p.go(SHRINE);
    p.die();
    p.run(1);
    p.strike(p.player, 1);
    p.go(CACHE);
    p.kill(301, 302);
    p.run(LIFT);
    p.die();
    expect(seen).toEqual([[{ shut: [], refilled: [] }, 0], ['respawn', ALL.length], [{ shut: [8], refilled: [5] }, 0], ['respawn', ALL.length]]);
  });
});

describe('the members of a battle at a save point', () => {
  const level = { ...makeLevel(), battles: [{ groupId: 20, gap: 0.4, ground: [box3(-9, 0, -9, 9, 5, 9)] }] } as Level;
  const dead = [101, 201, 202].map((id) => ({ id, faction: 'enemy', hp: () => 0 }));
  const killed = (won: number[]) => takeWorldPoint(dead, [], [], new Set(), [], [], heldBattles(level, new Set(won))).killed;
  it('named as dead only once it is won; a save that names them all the same is put right as it loads', () => {
    expect([killed([]), killed([20])]).toEqual([[101], [101, 201, 202]]);
    expect(pointOf({ killed: [101, 201], spent: [5] }, heldBattles(level, new Set()))).toEqual({ killed: [101], opened: [], spent: [5] });
    expect(pointOf({ killed: [201, 101], spent: [] }).killed, 'without battles: as it is written').toEqual([201, 101]);
  });
});

/** The step in which `id` first announces an attack, within `max` seconds; null = never. */
function attacks(q: Page, id: number, max = 25): number | null {
  let at: number | null = null, t = 0;
  const off = q.sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === id) at ??= t; });
  for (; t < max / FIXED_DT && at === null && q.player.alive(); t++) q.run();
  off();
  return at;
}

// What a class keeps outside its bodies (per world: ids, turns, slots) must not hold for the one who comes back under the same id:
// `retire()` or the rewind clears it. So he does all of it again: after his own death, and after only the player's.
describe('one who comes back fights as if he had never been there', () => {
  for (const cls of [undefined, 'archer', 'bandit', 'phantom', 'heavy'] as const)
    it(cls ?? 'blade', { timeout: 120_000 }, () => {
      const level = makeLevel();
      level.barredGates = [];
      level.spawns.enemies = [foe(501, 70, v(0, -20), { yaw: Math.PI, ...(cls ? { class: cls } : {}) })];
      const p = page(null, level);
      p.go(SHRINE);
      for (const life of ['first', 'after a death with him alive', 'after a death with him dead']) {
        expect([p.living(), p.enemy(501)!.hp(), p.enemy(501)!.awareness()], life).toEqual([[501], p.enemy(501)!.maxHp(), 'unaware']);
        p.run(1);
        p.go(v(0, -32));
        expect(attacks(p, 501), `${life}: he attacks`).not.toBeNull();
        if (life !== 'first') p.kill(501);
        p.die();
      }
    });

  for (const [i, name] of [[0, 'the Bandit King'], [1, 'the Dragon Empress'], [2, 'the Hollow Ronin']] as const)
    it(`${name}, unbeaten`, { timeout: 240_000 }, () => {
      const level = buildJourney(1), fort = level.forts[i], c = fort.courtyard, id = fort.bossSpawnId;
      const boss = level.spawns.enemies.find((e) => e.id === id)!;
      level.spawns.player = searchReturnPose(new Sim(level).physics, { x: (c.min.x + c.max.x) / 2, y: boss.pos.y, z: (c.min.z + c.max.z) / 2 }, 6)!;
      const p = page(null, level), log: string[] = [];
      p.sim.events.on('bossEngaged', (e) => log.push(`engaged ${e.fortId}`));
      p.sim.events.on('bossDisengaged', (e) => log.push(`let go ${e.fortId}`));
      for (let life = 0; life < 3; life++) {
        const him = p.enemy(id)!;
        expect(him.hp()).toBe(him.maxHp());
        expect(attacks(p, id, 40), `life ${life}: he attacks`).not.toBeNull();
        p.die();
      }
      expect(log).toEqual(['engaged', 'let go', 'engaged', 'let go', 'engaged', 'let go'].map((w) => `${w} ${fort.id}`));
    });
});

describe('the real journey', () => {
  it('everyone in it is rebuilt, and how long that takes', { timeout: 240_000 }, () => {
    const p = page(null, buildJourney(1));
    p.run(0.1);
    const all = p.living();
    p.kill(...all.slice(0, 5).filter((id) => p.enemy(id)!.hp() < 200));
    const back = p.die();
    const ms = [p.took()];
    for (let i = 0; i < 4; i++) { p.run(2); p.die(); ms.push(p.took()); }
    expect(back.sort((a, b) => a - b)).toEqual(all);
    expect(p.living()).toEqual(all);
    let step = performance.now();
    p.run();
    step = performance.now() - step;
    console.log(`REBUILD ${all.length} enemies: ${ms.map((n) => n.toFixed(1)).join(', ')} ms; the first step after it ${step.toFixed(1)} ms`);
  });

  it('a stealth kill, a death, the same stealth kill again: healed both times, and he counts once (the lead)', { timeout: 240_000 }, () => {
    const level = buildJourney(1), physics = new Sim(level).physics;
    // a blade on his own, on level ground, with room behind him
    const behind = (e: EnemySpawn): Vec3 => ({ x: e.pos.x - Math.sin(e.yaw) * 1.8, y: e.pos.y, z: e.pos.z - Math.cos(e.yaw) * 1.8 });
    const near = (e: EnemySpawn, m: number) => level.spawns.enemies.some((o) => o !== e && Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z) < m && Math.abs(o.pos.y - e.pos.y) < 8);
    const alone = level.spawns.enemies.find((e) => {
      const b = behind(e);
      return e.kind === 'ninja' && (e.class ?? 'blade') === 'blade' && !e.ambush && !near(e, 12) && Math.abs(physics.groundHeight(b.x, b.z, b.y + 0.5).y - e.pos.y) < 0.15
        && physics.lineOfSight({ ...b, y: b.y + 1 }, { ...e.pos, y: e.pos.y + 1 }) && physics.isFree(box3(b.x - 0.4, b.y + 0.2, b.z - 0.4, b.x + 0.4, b.y + 1.8, b.z + 0.4));
    })!;
    expect(alone, 'a blade standing alone').toBeDefined();
    const p = page(null, level), heals: GameEvents['heal'][] = [];
    const count = new RunTracker(p.sim.events, () => p.player.id, () => '', () => 0, 0, { resumeOnDeath: true });
    count.start();
    p.sim.events.on('heal', (e) => heals.push(e));
    for (const life of [1, 2]) {
      const him = p.enemy(alone.id)!;
      expect([him.hp(), him.awareness()], `life ${life}`).toEqual([him.maxHp(), 'unaware']);
      p.run(0.5);
      p.strike(p.player, 2);
      p.player.teleport(behind({ ...alone, pos: him.pos, yaw: him.yaw }), p.sim.context(emptyInput(), FIXED_DT), him.yaw);
      const held = (n: number, pressed: Action[] = []) => { for (let i = 0; i < n; i++) p.sim.step(scriptedInput(['sneak'], pressed), FIXED_DT); };
      held(15);
      held(1, ['attack']);
      held(120);
      expect(him.hp(), `life ${life}: enemy ${alone.id}`).toBe(0);
      expect([heals.filter((e) => e.source === 'assassination').length, count.uniqueKills], `life ${life}`).toEqual([life, 1]);
      if (life === 1) p.die();
    }
  });
});
