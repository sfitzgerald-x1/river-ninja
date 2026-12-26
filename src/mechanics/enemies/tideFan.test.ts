// The real summer entrance, including the game's scripted run from the wood to its exit.
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { FIXED_DT, type Actor, type EnemySpawn, type Level } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { angleDiff, box3, distXZ, sub3, yawOf, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { PhysicsWorld } from '../../core/physics';
import { HeartBattles } from '../../game/battles';
import { createGardenGroupsBattle, prepareGardenGroupDoors, type GardenGroupsBattle, type GardenGroupsSetup } from '../../game/gardenGroups';
import { components } from '../../game/registry';
import { courtLevel } from '../../world/journey/palace/courtBattle.testkit';
import { placeGardenGroups } from '../../world/journey/palace/gardenGroups';
import { HALL_FIRST_ON } from '../../world/journey/palace/hallIsFirst';
import type { Player } from '../player';
import { type NinjaActor, prepareNav } from './index';
import { bowInside, fanRun, forgetFan, tideFan } from './tideFan';
import { arrivedInAct, inArena, onActiveGround } from '../shared/battle';
import { isArcher } from '../archer';
import { deliverHit, makeHit } from '../shared/damage';
import type { BattleStep } from './battle';

const hides = ['summer-west', 'summer-southeast', 'summer-southwest', 'summer-east', 'summer-north', 'summer-northeast'];
function fourFrom(hide: string): number[] {
  const { from, of } = built.battles![0].acts![1].tides!;
  const ids = of[from.indexOf(hide)];
  expect(ids, hide).toHaveLength(4);
  return ids;
}
let built: Level, setup: GardenGroupsSetup;
beforeAll(() => {
  const shipped = HALL_FIRST_ON.on;
  HALL_FIRST_ON.on = true;
  try { built = courtLevel(1, false); } finally { HALL_FIRST_ON.on = shipped; }
  const battle = placeGardenGroups(built);
  built.battles = [battle];
  built.spawns.enemies = built.spawns.enemies.filter(s => s.groupId === battle.groupId);
  setup = prepareGardenGroupDoors(built)!;
  delete setup.stage.returns[2];
}, 600_000);

function summer(from: string, ids?: readonly number[], x = 74, z = 847, blocked = false) {
  const base = built.battles![0], acts = [...base.acts!];
  let hide = setup.stage.hides.find(h => h.id === from)!;
  let entry = setup;
  if (blocked) {
    // Keep the obstructed northeast approach as a regression even if the shipped wood moves.
    const floor = new PhysicsWorld(built), d = Math.hypot(14.25, 11);
    const ground = (x: number, z: number) => ({ x, z, y: floor.groundHeight(x, z, hide.at.y + 1.2).y });
    // Use the original default four abreast, not any narrower or paired launch the new wood needs.
    hide = { id: from, sign: 'wood', maxAtOnce: 4, at: ground(104.25, 856.5), exit: ground(104.25 - 14.25 * 3 / d, 856.5 - 11 * 3 / d) };
    entry = { ...setup, stage: { ...setup.stage, hides: setup.stage.hides.map(h => h.id === from ? hide : h) } };
  }
  // Isolate one tide at a time with the knight and his guards, leaving the shared turn free.
  if (ids) acts[1] = { ...acts[1], company: [3222, 3223], refill: undefined, later: acts[1].later?.filter(w => w.ids.includes(3105)),
    tides: ids.length ? { of: [[...ids]], from: [from] } : undefined };
  const battle = { ...base, starts: undefined, acts, hides: base.hides!.map(h => h.id === from ? hide : h) };
  const lawn = { x, y: hide.at.y, z };
  const level = { ...built, battles: [battle], spawns: { ...built.spawns, player: { ...lawn }, enemies: structuredClone(built.spawns.enemies) } };
  const sim = new Sim(level, { activation: true });
  const spawn = (s: EnemySpawn[]) => components.spawnSome(sim, level, s);
  let garden: GardenGroupsBattle;
  let result: BattleStep;
  const battles = new HeartBattles(level, null, { sim, spawn, onStep: (out, c) => { result = out; garden.onStep(out, c); } });
  const player = components.createPlayer(sim, level) as Player;
  components.spawnEnemies(sim, level);
  prepareNav(sim.physics);
  garden = createGardenGroupsBattle({ sim, setup: entry, spawn, battles, wonSeasons: 1 });
  const input = emptyInput();
  const step = () => {
    for (let i = 0; garden.stepEntrance(input, FIXED_DT).still; i++) {
      if (i > 600) throw new Error('summer entrance did not finish');
    }
    player.health.invuln = 1;
    sim.step(input, FIXED_DT);
    battles.step(sim.context(input, FIXED_DT));
  };
  let ticks = 0;
  return { sim, player, lawn, step, hide, act: acts[1], ticks: () => ticks, result: () => result, runner: () => {
    battles.step({ ...sim.context(input, FIXED_DT), time: sim.time + ++ticks * FIXED_DT });
    return result;
  } };
}
// Keep the real company, room and entrance. After the entrance drive only the runner and shell:
// script falls, not attacks. The waits below are fixture timings, not a player benchmark.
it('all eight summer tides take the room in order, even when the last cannot reach him', () => {
  const { sim, player, step, runner, ticks, result, act } = summer('summer-west');
  const { of, from, or, clear = 12 } = act.tides!;
  const expected = (k: number) => {
    const exit = setup.stage.hides.find(h => h.id === from[k])!.exit;
    return distXZ(player.pos, exit) < clear ? or?.[k] ?? from[k] : from[k];
  };
  const body = (id: number) => sim.actors.find(a => a.id === id)!;
  const fall = (id: number) => { body(id).hp = () => 0; };
  const here = [act.keeper!, ...act.company!, act.caster!, ...of.flat()];
  const alive = () => here.filter(id => body(id)?.hp() > 0).length;
  const arrivals = (out: BattleStep) => out.arrivals?.filter(a => a.hideId).map(a => a.ids) ?? [];
  const none = (n: number) => { for (let i = 0; i < n; i++) expect(arrivals(runner())).toEqual([]); };
  step();
  expect(result().hideSigns?.map(s => s.ids)).toEqual([of[0]]);
  step(); // play the whole entrance, then one fighting tick
  expect(alive()).toBe(14);
  let count = alive();
  none(179);
  for (const [i, ids] of of.entries()) {
    const due = ticks();
    if (i === 0) {
      none(59);
      fall(3092);
      none(60);
      fall(3093);
    }
    if (i === 1) {
      none(60); // one survivor still counts; the timeout cannot overfill the floor
      fall(3279);
    }
    expect(arrivals(runner())).toEqual([ids]);
    expect(alive()).toBeLessThanOrEqual(16);
    const wait = (ticks() - due - 1) * FIXED_DT;
    console.log(`${expected(i)} #${i + 1}: ${count} alive when signed, ${wait.toFixed(3)} s waiting for room (scripted)`);
    if (i === of.length - 1) break;
    runner();
    if (i === 1) fall(of[0][3]); // the first tide's last man, bypassed but not dismissed
    ids.slice(0, 3).forEach(fall);
    if (i === 3) {
      expect(runner().hideSigns).toBeUndefined();
      fall(ids[3]);
      none(240); // cannot sign until the knight is down
      fall(3110);
    }
    count = alive();
    expect(runner().hideSigns?.map(s => [s.hideId, s.ids])).toEqual([[expected(i + 1), of[i + 1]]]);
    none(i === 0 ? (act.tides!.lastManSec ?? 10) / FIXED_DT - 1 : 179);
    if (i !== 0 && i !== 3) fall(ids[3]);
  }
}, 60_000);

it('a four fans across an internal seam but a bow keeps 3 m from a re-entrant corner', () => {
  const ground = [box3(0, 0, 0, 10, 1, 20), box3(10, 0, 0, 20, 1, 10)];
  expect(bowInside(ground, 10, 7)).toBe(true); // joins are not edges
  expect(bowInside(ground, 8, 8)).toBe(false); // the missing quadrant is less than 3 m away diagonally
  expect(bowInside(ground, 7.8, 7.8)).toBe(true);
});

// One stationary player three metres inside the summer boundary on each hiding place's side.
const edges = [[65.5, 836], [99, 836], [80.5, 836], [109, 845], [86, 863.5], [109, 856.5]];
it.each(hides)('%s: a four fans inside the open ground and its strip', from => {
  const ids = fourFrom(from);
  const [x, z] = edges[hides.indexOf(from)];
  const { sim, player, step } = summer(from, ids, x, z);
  const battle = sim.level.battles![0];
  const legal = (p: Vec3) => onActiveGround(sim.physics, battle, p.x, p.z, p.y);
  let actors: Actor[] = [];
  for (let i = 0; i < 360 && !actors.length; i++) {
    step();
    actors = sim.actors.filter(a => ids.includes(a.id));
  }
  expect(actors.length, `spawn at ${JSON.stringify(player.pos)}`).toBe(4);
  expect(Math.hypot(player.pos.x - x, player.pos.z - z)).toBeLessThan(0.01);
  expect(sim.physics.waterAt(x, z)?.surfaceY ?? -Infinity).toBeLessThan(player.pos.y);
  for (let t = 1; t <= 90; t++) {
    step();
    if (t === 1) {
      const { rotation, fallback } = tideFan(actors[0])!.four;
      console.log(`${from} edge (${x},${z}): rotation ${rotation} fallback ${fallback}`);
    }
    for (const a of actors) {
      if (t === 1) expect(legal(tideFan(a)!.target), `target ${a.id}`).toBe(true);
      if (!legal(a.pos)) throw new Error(`${a.id} beyond the strip at step ${t}: ${JSON.stringify(a.pos)}`);
    }
  }
}, 60_000);

// The northern edge is z=866.5 m here. Check the whole disc independently of the selector.
it.each(['summer-north', 'summer-northeast'])('%s: a four fans onto the lawn, leaving the bow 3 m inside the north edge', from => {
  const ids = fourFrom(from);
  const { sim, step, player } = summer(from, ids, from === 'summer-north' ? 86 : 104, 863.5);
  for (let t = 0; t <= spawnTick + 1; t++) step();
  expect(player.pos.z).toBeCloseTo(863.5, 1);
  const battle = sim.level.battles![0];
  const actors = ids.map(id => sim.actors.find(a => a.id === id)!);
  const check = () => {
    for (const actor of actors) {
      const fan = tideFan(actor)!, { x, y, z } = fan.target;
      console.log(`North ${from} ${actor.id}: ${x.toFixed(2)},${z.toFixed(2)} inset ${(866.5 - z).toFixed(2)} m`);
      expect(onActiveGround(sim.physics, battle, x, z, y, false), `strip target for ${actor.id}`).toBe(true);
      if (actor.view().ninjaClass !== 'archer') continue;
      expect(fan.offset, 'actual firing place').toBeDefined();
      for (let i = 0; i < 360; i++) {
        const a = i * Math.PI / 180;
        expect(onActiveGround(sim.physics, battle, x + 3 * Math.cos(a), z + 3 * Math.sin(a), y, false), `bow ${actor.id} at ${i}°`).toBe(true);
      }
    }
  };
  check();
  // Less than a recheck: the northeastern red's uncorrected offset puts him in the strip.
  const four = tideFan(actors[0])!.four, before = four.checked;
  player.pos.z += 1.5;
  for (const actor of actors) fanRun(sim.context(emptyInput(), FIXED_DT), actor);
  expect(four.checked).toBe(before);
  check();
}, 60_000);

// Good 8 and 17: sample the recorded player path while the four still have their orders.
// Exercise fits and translations only, not ordinary retreat after release.
it.each([
  { seed: 8, path: [[74, 861.7], [76.6, 860.3], [80.3, 858.3], [81.1, 859.8], [85.6, 858.2], [88, 858.3]] },
  { seed: 17, path: [[82.9, 865.8], [86.6, 864.1], [90.3, 862.3], [91, 861.2], [91.4, 862.9], [93.4, 860.8], [93.4, 858.4]] },
])('good $seed: a four fans out of the northeast with 3254 clear of the northern edge', ({ seed, path }) => {
  const from = 'summer-northeast', ids = fourFrom(from);
  const { sim, step, player } = summer(from, ids, path[0][0], path[0][1]);
  for (let t = 0; t <= spawnTick + 1; t++) step();
  const four = tideFan(sim.actors.find(a => a.id === 3254)!)!.four;
  const ctx = sim.context(emptyInput(), FIXED_DT);
  let assigned = 0;
  for (const [x, z] of path) {
    Object.assign(player.pos, { x, z });
    for (const m of four.mates) fanRun(ctx, m.actor!);
    for (const m of four.mates) {
      const t = m.target;
      expect(onActiveGround(sim.physics, sim.level.battles![0], t.x, t.z, t.y, false), `good ${seed}: strip target for ${m.id}`).toBe(true);
      if (m.id !== 3254 || m.ordinaryBow) continue; // blocked sight: no firing place claimed
      expect(m.offset).toBeDefined();
      assigned++;
      console.log(`Good ${seed} player ${x},${z}: 3254 target ${t.x.toFixed(2)},${t.z.toFixed(2)}`);
      expect(t.z).toBeLessThanOrEqual(866.5 - 3);
      expect(t.x).toBeLessThanOrEqual(112 - 3);
    }
  }
  expect(assigned).toBeGreaterThan(0);
}, 60_000);

// Recorded retreats after the fan released 3254. Leave the battle and turn running;
// stop the other fighters so they cannot displace her or distract the pursuer.
it.each([
  { which: 'good 8', x: 100.7, z: 869.9, px: 99.7, pz: 867.2, blow: true },
  { which: 'good 17', x: 111, z: 870.48, px: 106.7, pz: 869.3, blow: false },
  { which: '2 m beyond', x: 111, z: 872.5, px: 106.7, pz: 869.3, blow: false },
])('summer 3254 $which: returns from the strip and warns only inside', ({ which, x, z, px, pz, blow }) => {
  const from = 'summer-northeast', ids = fourFrom(from);
  const { sim, player, step, result } = summer(from, ids, px, pz);
  for (let t = 0; t <= spawnTick + 110; t++) step();
  const bow = sim.actors.find(a => a.id === 3254)!;
  if (!isArcher(bow)) throw new Error('missing 3254');
  expect(arrivedInAct(sim.physics, bow)).toBe(true);
  forgetFan(sim.physics, bow.id);
  for (const a of sim.actors) if (a !== player && a !== bow) a.update = () => {};
  const place = (a: Actor, x: number, z: number) => {
    Object.assign(a.pos, { x, z, y: sim.physics.groundHeight(x, z, a.pos.y + 2).y });
    Object.assign(a.vel, { x: 0, y: 0, z: 0 });
  };
  const inside = () => inArena(sim.physics, bow, bow.pos.x, bow.pos.z, bow.pos.y);
  place(bow, x, z);
  if (which === 'good 17') bow.vel.z = 6; // one step before the recorded z=870.6
  place(player, px, pz);
  const ctx = sim.context(emptyInput(), FIXED_DT);
  bow.notice(ctx, { ...player.pos }, 'group');
  if (blow) expect(deliverHit(ctx, bow, makeHit(player, bow, { kind: 'swipe', damage: 1, knockback: 16 })).applied).toBe(true);
  const warnings: number[] = [], escaped: number[] = [], illegalGoals = new Set<string>();
  sim.events.on('enemyTelegraph', e => {
    if (e.enemyId !== bow.id) return;
    warnings.push(sim.time);
    if (!inside()) escaped.push(sim.time);
  });
  expect(inside()).toBe(z <= 870.5);
  const initialChecks = bow.actGroundChecks;
  let peak = z, back = inside() ? 0 : Infinity, outside = 0, resets = 0, maxStep = 0, peakChecks = 0;
  for (let t = 1; t <= 720; t++) {
    if (t < 180) place(player, Math.min(bow.pos.x, px + t * 0.1), Math.min(869.3, bow.pos.z - 3, pz + t * 0.1));
    else place(player, 96.6, 857.5);
    const before = { ...bow.pos }, checks = bow.actGroundChecks;
    step();
    peakChecks = Math.max(peakChecks, bow.actGroundChecks - checks);
    resets += result().reset.length;
    peak = Math.max(peak, bow.pos.z);
    maxStep = Math.max(maxStep, distXZ(before, bow.pos));
    if (!inside()) { outside++; back = Infinity; }
    else if (back === Infinity) back = t;
    const { role, retreatTo, goal } = bow.debug();
    const dest = role === 'retreat' ? retreatTo : role === 'reposition' ? goal : null;
    if (dest && !inArena(sim.physics, bow, dest.x, dest.z, dest.y)) illegalGoals.add(`${role}: ${dest.x},${dest.z}`);
  }
  console.log(`${which}: peak ${peak}, back ${back}, outside ${outside}, warnings ${warnings.length}, resets ${resets}, box checks ${bow.actGroundChecks - initialChecks} in 720 ticks, peak ${peakChecks}/tick`);
  expect(resets).toBe(0);
  expect(arrivedInAct(sim.physics, bow)).toBe(true);
  expect(maxStep, 'walk back, no snap').toBeLessThan(0.5);
  expect(escaped).toEqual([]);
  expect([...illegalGoals]).toEqual([]);
  expect(back).toBeLessThanOrEqual(120);
  if (z > 870.5) expect(peak).toBeLessThanOrEqual(z + 1e-6);
  if (!blow && z < 870.5) expect(outside).toBe(0);
  expect(warnings.length).toBeGreaterThan(0);
}, 60_000);

const degrees = 180 / Math.PI;
const minPair = (actors: Actor[], gap: (p: Vec3, q: Vec3) => number) =>
  Math.min(...actors.flatMap((a, i) => actors.slice(i + 1).map(b => gap(a.pos, b.pos))));
const spawnTick = Math.round(3 / FIXED_DT); // first sign at step zero
let peakSpawn = 0, peakFirst = 0, peakRecheck = 0;
afterAll(() => console.log(`Summer peak physics calls: spawn ${peakSpawn}; first actor tick ${peakFirst}; recheck ${peakRecheck}`));

// Public physics calls, including nested calls. The same counters run on the no-tide control.
function measure({ sim, step }: ReturnType<typeof summer>) {
  const queries = (['groundHeight', 'groundHeightAmong', 'isFree', 'isFreeAmong', 'queryInto', 'querySolids', 'terrainHeight', 'zonesAt', 'inZone', 'waterAt', 'raycast', 'lineOfSight', 'moveAndCollide'] as const)
    .map(key => vi.spyOn(sim.physics, key));
  return {
    counted(advance = step) {
      for (const spy of queries) spy.mockClear();
      advance();
      return queries.reduce((n, spy) => n + spy.mock.calls.length, 0);
    },
    stop() { for (const spy of queries) spy.mockRestore(); },
  };
}

it.each(hides)('%s: a four fans out on foot before warning', from => {
  const ids = fourFrom(from), run = summer(from, ids);
  const { sim, player, lawn, step, hide } = run;
  const reached = new Set<number>(), early: string[] = [];
  function warning(id: number, kind: string) {
    if (ids.includes(id) && !reached.has(id)) early.push(`${id}: ${kind} at ${sim.time.toFixed(3)} s`);
  }
  sim.events.on('enemyTelegraph', e => warning(e.enemyId, e.kind));
  sim.events.on('teleport', e => warning(e.actorId, e.phase));
  const { counted, stop } = measure(run);
  let actors: Actor[] = [];
  for (let t = 0; t < 360 && !actors.length; t++) {
    const cost = counted();
    actors = sim.actors.filter(a => ids.includes(a.id));
    if (actors.length) {
      expect(t).toBe(spawnTick);
      peakSpawn = Math.max(peakSpawn, cost);
    }
  }
  // Spawn is t=0. The runner first sees the four in the next tick; the scripted lead-in counts.
  peakFirst = Math.max(peakFirst, counted());
  stop();
  expect(actors.map(a => a.id).sort((a, b) => a - b)).toEqual(ids);
  expect(actors.map(a => a.view().ninjaClass ?? 'blade').sort()).toEqual(
    ['blade', 'blade', 'blade', [3238, 3239, 3254, 3255].includes(ids[3]) ? 'archer' : 'phantom'].sort());
  const centre = { ...player.pos };
  const yaw = (p: Vec3) => yawOf(sub3(p, centre));
  console.log(`${from} centre: ${centre.x.toFixed(2)},${centre.z.toFixed(2)}; spawn ${actors.map(a => `${a.pos.x.toFixed(1)},${a.pos.z.toFixed(1)}`).join(' ')}`);
  const offsets = actors.map(a => {
    const fan = tideFan(a);
    expect(fan, `assignment for ${a.id}`).toBeDefined();
    const { bearing, target } = fan!, archer = a.view().ninjaClass === 'archer';
    const radius = distXZ(target, centre);
    console.log(`${a.id} target ${target.x.toFixed(1)},${target.z.toFixed(1)} Δ° ${(angleDiff(bearing, yaw(target))*degrees).toFixed(1)} ordinary=${!fan!.offset} rot=${fan!.four.rotation} fallback=${fan!.four.fallback}`);
    if (fan!.offset) {
      if (!fan!.four.fallback) expect(angleDiff(bearing, yaw(target)) * degrees).toBeCloseTo(fan!.four.rotation, 5);
      expect(radius).toBeGreaterThanOrEqual((archer ? 12 : 8) - 1e-6);
      if (!archer) expect(radius).toBeLessThanOrEqual(12 + 1e-6);
    }
    return { a, target: { ...target }, offset: angleDiff(yaw(hide.at), bearing) * degrees };
  });
  offsets.map(r => r.offset).sort((a, b) => a - b).forEach((v, i) => expect(v).toBeCloseTo(-90 + 60 * i, 5));
  const angles: string[] = [];
  const angle = (a: Vec3, b: Vec3) => Math.abs(angleDiff(yaw(a), yaw(b))) * degrees;
  const snapshot = () => `${minPair(actors, distXZ).toFixed(2)} m, yaw ${actors.map(a => (yaw(a.pos) * degrees).toFixed(1)).join('/')} at ${actors.map(a => `${a.pos.x.toFixed(1)},${a.pos.z.toFixed(1)}${tideFan(a)?.released ? '*' : ''}`).join(' ')}`;
  const four = tideFan(actors[0])!.four;
  let checked = four.checked, rechecks = 0;
  let contact = '', contactGap = Infinity;
  const near = (tick: number) => {
    if (four.checked !== checked) { checked = four.checked; rechecks++; }
    if (!contact && actors.some(a => distXZ(a.pos, player.pos) <= 3.2)) {
      contact = `t${tick}: ${snapshot()}`;
      contactGap = minPair(actors, distXZ);
    }
  };
  for (let t = 1; t <= 90; t++) {
    if (t > 1) step();
    near(t);
    const onRing = offsets.filter(({ a, target }) => distXZ(a.pos, target) <= 0.4).map(r => r.a);
    for (const a of onRing) reached.add(a.id);
    if (onRing.length === 4) expect(minPair(onRing, angle)).toBeGreaterThanOrEqual(60 - 1e-6);
    if (t % 30 === 0) angles.push(minPair(actors, angle).toFixed(1));
  }
  const gap = minPair(actors, distXZ);
  const at90 = snapshot();
  expect(early).toEqual([]);
  for (let t = 91; !contact && t <= 900; t++) { step(); near(t); }
  console.log(`${from}: ${at90}; minimum degrees at 0.5/1/1.5 s: ${angles.join('/')}; sword ${contact || 'not reached: ' + snapshot()}`);
  console.log(`Rechecks ${from} until sword: ${rechecks}`);
  expect(distXZ(centre, lawn)).toBeLessThan(0.01);
  expect(gap).toBeGreaterThanOrEqual(2.5);
  expect(contactGap).toBeLessThan(Infinity);
  expect(contactGap).toBeGreaterThanOrEqual(2.5);
}, 60_000);

it('a tower-blocked red gives up his spoke after 1.5 s without a metre of progress and attacks by the regular route', () => {
  const from = 'summer-northeast', ids = [3243, 3244, 3245, 3254], id = ids[1];
  const { sim, step, player } = summer(from, ids, 74, 847, true);
  for (let t = 0; t <= spawnTick + 1; t++) step();
  const red = sim.actors.find(a => a.id === id)!;
  const mark = tideFan(red)!;
  const chest = (p: Vec3) => ({ ...p, y: p.y + 1 });
  expect(sim.physics.raycast(chest(red.pos), chest(mark.target))?.solid?.tag).toBe('summer-tower');
  let warned = 0;
  sim.events.on('enemyTelegraph', e => { if (e.enemyId === id && !warned) warned = sim.time; });
  for (let t = 0; t < 480 && !mark.released; t++) step();
  expect(mark.released).toBe('blocked');
  expect(distXZ(red.pos, player.pos)).toBeGreaterThan(6);
  expect(mark.until - mark.progress!.at).toBeCloseTo(1.5, 6);
  expect(warned).toBe(0);
  const roles: Record<string, number> = {};
  let metres = 0, following = 0;
  for (let t = 0; t < 900 && !warned; t++) {
    const before = { ...red.pos };
    step();
    const debug = (red as NinjaActor).debug();
    roles[debug.role] = (roles[debug.role] ?? 0) + 1;
    if (debug.following) following++;
    metres += distXZ(before, red.pos);
  }
  console.log(`Chase ${id}: ${metres.toFixed(2)} m, ${following} following, roles (steps) ${JSON.stringify(roles)}`);
  expect(warned).toBeGreaterThan(mark.until);
  console.log(`Tower ${id}: last metre ${mark.progress!.at.toFixed(3)}, released ${mark.until.toFixed(3)}, warning ${warned.toFixed(3)}`);
}, 120_000);

it('compares the same step without the four and counts each moving-player recheck', () => {
  const control = summer('summer-west', []);
  for (let t = 0; t < spawnTick; t++) control.step();
  const base = measure(control);
  console.log(`Summer without tide at tick ${spawnTick}: ${base.counted()} / ${base.counted()}`);
  base.stop();
  const costs: number[] = [], direct: number[] = [];
  for (const from of hides) {
    const ids = fourFrom(from), r = summer(from, ids);
    for (let t = 0; t <= spawnTick + 1; t++) r.step();
    const first = r.sim.actors.find(a => a.id === ids[0])!;
    const four = tideFan(first)!.four;
    const was = four.checked;
    r.player.pos.z += 2.2;
    const m = measure(r);
    const cost = m.counted();
    expect(four.checked).not.toBe(was);
    expect(four.checked!.z).toBeCloseTo(r.player.pos.z, 3);
    costs.push(cost);
    peakRecheck = Math.max(peakRecheck, cost);
    // A second crossing isolates placement alone, without charging the player or other actors to the fan.
    r.player.pos.z -= 2.2;
    const ctx = r.sim.context(emptyInput(), FIXED_DT);
    const only = m.counted(() => { for (const a of four.mates) fanRun(ctx, a.actor!); });
    direct.push(only);
    m.stop();
    console.log(`${from}: recheck ${cost} whole step, ${only} fan alone on return; rotation ${four.rotation}, fallback ${four.fallback}`);
  }
  const median = (a: number[]) => { a.sort((x, y) => x - y); return (a[2] + a[3]) / 2; };
  console.log(`Median recheck: ${median(costs)} whole step, ${median(direct)} fan alone on return`);
}, 120_000);
