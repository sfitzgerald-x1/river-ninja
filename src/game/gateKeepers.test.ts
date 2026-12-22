import { describe, expect, it } from 'vitest';
import { BarredGates, LIFT_CLEAR_S } from '../core/barredGates';
import type { Actor, BarredGate, CharacterView, EnemySpawn, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { box3, type Vec3 } from '../core/math';
import { Sim } from '../core/sim';
import { terrainFromFn } from '../core/terrain';
import { AREA_M, GateKeepers, OPEN_S, REACH_M } from './gateKeepers';
import { applySaveToLevel, parseSave, persistableKilled, serializeSave, type RunSave } from './runSave';

// a maze-wide court (x, z -50..50) whose north gate stands at z 50; a wall hides the gate from the west side of its approach
const POSTS: Vec3[] = [{ x: 0, y: 0, z: 45 }, { x: 40, y: 0, z: -40 }, { x: -40, y: 0, z: -40 }];
const GATE: BarredGate = { id: 7, bar: [box3(-2, 0, 50, 2, 4, 50.5)], court: box3(-50, -0.5, -50, 50, 3, 50), groups: [40, 41, 42], keepers: true };
const makeLevel = (n = 3, gate = GATE): Level =>
  ({
    terrain: terrainFromFn(-150, -150, 2, 151, 151, () => 0),
    solids: [{ id: 1, box: box3(-20, 0, 44, -4, 6, 45), material: 'rock' }],
    zones: [], rivers: [], decor: [], checkpoints: [], forts: [], pickups: [],
    bounds: box3(-150, -20, -150, 150, 60, 150),
    spawns: { player: { x: 0, y: 0, z: -45 }, playerYaw: 0, enemies: POSTS.slice(0, n).map((pos, i): EnemySpawn => ({ id: 101 + i, kind: 'ninja', pos: { ...pos }, yaw: 0, groupId: 40 + i })) },
    barredGates: [gate],
  }) as unknown as Level;
type Man = Actor & { life: number };
const man = (id: number, pos: Vec3, faction: 'player' | 'enemy' = 'enemy'): Man => {
  const m = { id, faction, kind: faction === 'player' ? 'player' : 'ninja', pos: { ...pos }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, life: 30, hp: () => m.life, maxHp: () => 30, alive: () => m.life > 0, awareness: () => 'unaware', update: () => undefined, bounds: () => box3(m.pos.x - 0.35, m.pos.y, m.pos.z - 0.35, m.pos.x + 0.35, m.pos.y + 1.7, m.pos.z + 0.35) };
  return m as unknown as Man;
};
/** The game's order: the gates are built from the whole level, then the save removes its dead, then the living are spawned. */
function rig(saved: RunSave | null = null, level = makeLevel()) {
  const sim = new Sim(level);
  const barred = new BarredGates(sim, { opened: saved ? (saved.opened ?? []) : undefined, warn: () => undefined });
  if (saved) applySaveToLevel(level, saved);
  const player = man(1, { x: 0, y: 0, z: -45 }, 'player');
  sim.add(player);
  for (const s of level.spawns.enemies) sim.add(man(s.id, s.pos));
  const keepers = new GateKeepers(barred.keeperGates(), () => sim.actors, sim.physics, saved?.reached);
  if (saved) barred.restore();
  let news = 0;
  const run = (seconds = FIXED_DT) => {
    for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) {
      sim.step(emptyInput(), FIXED_DT);
      barred.step();
      if (keepers.step({ pos: player.pos, alive: player.alive() }, FIXED_DT)) news++;
    }
  };
  const at = (x: number, z: number, y = 0) => { player.pos.x = x; player.pos.y = y; player.pos.z = z; run(); };
  const kill = (id: number) => { (sim.actors.find((a) => a.id === id) as Man).life = 0; };
  const line = () => { const v = keepers.view([]); return v && `${v.fallen}/${v.total}${v.open ? ' open' : ''} [${v.living.map((l) => l.id)}]`; };
  const save = (): RunSave => parseSave(serializeSave({ v: 1, level: 'ascent', seed: 3, shrine: null, shrines: [], pose: null, time: 10, kills: 0, deaths: 0, bosses: 0, beaten: [], rung: [], abilities: [], killed: persistableKilled(keepers.fallenIds(), [], new Set()), counted: [], spent: [], opened: barred.openedIds(), reached: keepers.reachedIds(), savedAt: 0 } as unknown as RunSave), { level: 'ascent', seed: 3 })!;
  return { sim, barred, keepers, player, run, at, kill, line, save, news: () => news, shut: () => !barred.isOpen(7) };
}

describe('the gatekeepers’ line and marks', () => {
  it('nothing before he has reached the gate: near enough and in plain sight, or touching it', () => {
    const r = rig();
    r.run(1);
    expect(r.line()).toBeNull();
    r.at(0, 50 - REACH_M - 1);
    expect(r.line()).toBeNull(); // too far
    r.at(-15, 41);
    expect(r.line()).toBeNull(); // near, but behind the wall
    expect(r.news()).toBe(0);
    r.at(0, 50 - REACH_M + 1);
    expect([r.line(), r.news(), r.keepers.reachedIds()]).toEqual(['0/3 [101,102,103]', 1, [7]]);
    const blind = new GateKeepers(rig().barred.keeperGates(), () => [], { lineOfSight: () => false });
    blind.step({ pos: { x: 0, y: 0, z: 48 }, alive: true }, FIXED_DT);
    expect(blind.reachedIds()).toEqual([]);
    blind.step({ pos: { x: 0, y: 0, z: 49.6 }, alive: true }, FIXED_DT);
    expect(blind.reachedIds()).toEqual([7]);
  });

  it('they stay while he goes back through the maze for the ones he skipped, vanish outside it, and return with him', () => {
    const r = rig();
    r.at(0, 40);
    r.at(40, -45); // the far corner, 100 m from the gate
    expect(r.line()).toBe('0/3 [101,102,103]');
    r.at(0, 50.5 + AREA_M - 1); // past the gate, still in its area
    expect(r.line()).not.toBeNull();
    r.at(0, 50.5 + AREA_M + 1);
    expect(r.line()).toBeNull();
    r.at(-49, -49);
    expect([r.line(), r.news()]).toEqual(['0/3 [101,102,103]', 1]);
  });

  it('counts up in the step one falls; says it is open for OPEN_S after the lift, then nothing', () => {
    const r = rig();
    r.at(0, 40);
    r.kill(102);
    expect(r.line()).toBe('1/3 [101,103]');
    r.kill(103);
    r.kill(101);
    r.run();
    expect([r.line(), r.shut()]).toEqual(['3/3 []', true]);
    r.run(LIFT_CLEAR_S + 0.1);
    expect([r.line(), r.shut()]).toEqual(['3/3 open []', false]);
    r.run(OPEN_S);
    expect(r.line()).toBeNull();
  });

  it('four in one yard, two of whom fall in the same step: the count goes up by two, and the gate lifts once', () => {
    const lv = makeLevel(3, { ...GATE, groups: [40] });
    lv.spawns.enemies = [101, 102, 103, 104].map((id, i) => ({ id, kind: 'ninja', pos: { x: i * 2 - 3, y: 0, z: 40 }, yaw: 0, groupId: 40 }));
    const r = rig(null, lv);
    let lifts = 0;
    r.sim.events.on('barredGate', () => lifts++);
    r.at(0, 36);
    expect(r.line()).toBe('0/4 [101,102,103,104]');
    r.kill(102);
    r.kill(104);
    r.run();
    expect(r.line()).toBe('2/4 [101,103]');
    r.kill(101);
    r.kill(103);
    r.run(LIFT_CLEAR_S + 1);
    expect([r.line(), lifts]).toEqual(['4/4 open []', 1]);
  });

  it('a mark stands over the head of the character as drawn', () => {
    const r = rig(null, makeLevel(1));
    r.at(0, 40);
    const v = r.keepers.view([{ id: 101, pos: { x: 1, y: 2, z: 3 }, height: 1.7 } as unknown as CharacterView]);
    expect(v).toEqual({ gateId: 7, total: 1, fallen: 0, living: [{ id: 101, pos: { x: 1, y: 3.7, z: 3 } }], open: false });
  });

  it('dead he sees nothing; back alive the line follows whoever stands then', () => {
    const r = rig();
    r.at(0, 40);
    r.kill(102);
    r.run();
    (r.player as Man).life = 0;
    r.run();
    expect(r.line()).toBeNull();
    (r.player as Man).life = 30;
    r.at(0, -45);
    expect(r.line()).toBe('1/3 [101,103]');
  });
});

describe('a gate with keepers across a save', () => {
  // (the save holds the world of the last save point, worldReset.ts; who fell since stands again: worldReset.test.ts)
  it('saved at any moment: the count, the marks and the gate are as they were then', () => {
    const a = rig();
    a.at(0, 40);
    a.kill(101);
    a.run();
    const b = rig(a.save());
    b.at(40, -45);
    expect([b.line(), b.shut(), b.news()]).toEqual(['1/3 [102,103]', true, 0]);
    b.kill(102);
    b.kill(103);
    const inThatStep = b.save(); // the very step the last one falls: the gate itself is still shut
    expect([inThatStep.opened, inThatStep.killed]).toEqual([[], [101, 102, 103]]);
    const c = rig(inThatStep);
    expect(c.shut()).toBe(false);
    c.at(0, 40);
    expect(c.line()).toBeNull(); // open at a load: nothing to say
    b.run(LIFT_CLEAR_S + 0.1);
    expect(rig(b.save()).shut()).toBe(false);
  });

  it('never open with a keeper alive: a save that calls the gate open, with one of them back on the map', () => {
    const a = rig();
    a.at(0, 40);
    const s = { ...a.save(), opened: [7], killed: [101, 103] };
    const b = rig(s);
    b.at(0, 40);
    expect([b.shut(), b.line()]).toEqual([true, '2/3 [102]']);
  });

  it('a gate this map does not have stays in the save; a gate without keepers has no line', () => {
    const plain = makeLevel(3, { ...GATE, keepers: undefined });
    const r = rig({ ...rig().save(), reached: [99] }, plain);
    r.at(0, 40);
    expect([r.keepers.any, r.line(), r.keepers.reachedIds()]).toEqual([false, null, [99]]);
  });
});
