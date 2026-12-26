import { describe, expect, it, vi } from 'vitest';
import { AWAY_S, BarredGates, LIFT_CLEAR_S, memberIds, OUT_S, SHUT_TIME_S } from '../core/barredGates';
import type { Actor, BarredGate, CharacterView, EnemySpawn, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { box3, type Vec3 } from '../core/math';
import { Sim } from '../core/sim';
import { terrainFromFn } from '../core/terrain';
import { buildJourney } from '../world';
import { AREA_M, GateKeepers, HIDDEN_S, OPEN_S, REACH_M, SEAL_M, sealsOf, TOLD_S } from './gateKeepers';
import { components } from './registry';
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
  const m = { id, faction, kind: faction === 'player' ? 'player' : 'ninja', pos: { ...pos }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, life: 30, hp: () => m.life, maxHp: () => 30, alive: () => m.life > 0, awareness: () => 'unaware', view: () => ({}), update: () => undefined, bounds: () => box3(m.pos.x - 0.35, m.pos.y, m.pos.z - 0.35, m.pos.x + 0.35, m.pos.y + 1.7, m.pos.z + 0.35) };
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
  const keepers = new GateKeepers(barred.facts(), () => sim.actors, sim.physics, saved?.reached);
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
    const blind = new GateKeepers(rig().barred.facts(), () => [], { lineOfSight: () => false });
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

  it('`ground`: the line stands there too, beyond the court\u2019s own box, and nowhere between or behind them', () => {
    const far = { ...GATE, ground: [box3(-90, -0.5, -10, -50, 3, 10), box3(20, -0.5, -70, 40, 3, -50)] };
    const r = rig(null, makeLevel(3, far));
    r.at(0, 40);
    for (const [x, z] of [[-88, 0], [30, -68]]) {
      r.at(x, z);
      expect(r.line(), `${x}, ${z}`).toBe('0/3 [101,102,103]');
    }
    for (const [x, z] of [[-88, 20], [-10, -60], [30, -75]]) {
      r.at(x, z);
      expect(r.line(), `${x}, ${z}`).toBeNull();
    }
    const old = rig();
    old.at(0, 40);
    old.at(-88, 0);
    expect(old.line(), 'without it as ever').toBeNull();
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

  it('keepers with a `courtName`: the line speaks as at a court, every one who lives is marked, nothing in the moment before it lifts, then that it is open', () => {
    const r = rig(null, makeLevel(3, { ...GATE, courtName: 'the village' }));
    const says = () => r.keepers.view([])?.says ?? null;
    r.at(0, 40);
    expect([says(), r.line()]).toEqual([{ kind: 'all', left: 3, court: 'the village' }, '0/3 [101,102,103]']);
    r.kill(102);
    r.run();
    expect([says(), r.line()]).toEqual([{ kind: 'all', left: 2, court: 'the village' }, '1/3 [101,103]']);
    r.kill(101);
    r.kill(103);
    r.run();
    expect([says(), r.shut()]).toEqual([null, true]);
    r.run(LIFT_CLEAR_S + 0.1);
    expect([r.line(), r.shut()]).toEqual(['3/3 open []', false]);
  });

  it('`only`: a keeper\u2019s own men share his group but are neither counted nor marked, also after a reload and after a death', () => {
    // 101 and 102 are the keepers; 103 follows one of them
    const yard = () => {
      const lv = makeLevel(3, { ...GATE, groups: [40], only: [101, 102] });
      lv.spawns.enemies = [101, 102, 103].map((id, i) => ({ id, kind: 'ninja', pos: { x: i * 2 - 3, y: 0, z: 40 }, yaw: 0, groupId: 40 }));
      return lv;
    };
    const r = rig(null, yard());
    r.at(0, 36);
    expect(r.line()).toBe('0/2 [101,102]');
    r.kill(103);
    r.run();
    expect(r.line()).toBe('0/2 [101,102]');
    r.kill(102);
    r.run();
    expect(r.line()).toBe('1/2 [101]');
    const b = rig(r.save(), yard());
    b.at(0, 36);
    expect([b.line(), b.shut()]).toEqual(['1/2 [101]', true]);
    r.kill(101); // (nobody else: his man, had he lived, would not hold it)
    r.run(LIFT_CLEAR_S + OPEN_S + 0.2);
    expect(r.shut()).toBe(false);
    r.barred.reset([]);
    for (const id of [101, 102, 103]) (r.sim.actors.find((a) => a.id === id) as Man).life = 30;
    r.barred.restore();
    r.run();
    expect([r.line(), r.shut()]).toEqual(['0/2 [101,102]', true]);
    r.kill(101);
    r.kill(102); // (103 lives)
    r.run(LIFT_CLEAR_S + 0.1);
    expect(r.shut()).toBe(false);
  });

  it('`held`: with every keeper down it stays shut and one short, the mark over who holds it once he is there, and it lifts 1 s after the hold ends', () => {
    let held: readonly number[] = [201, 202];
    const level = makeLevel(), ids = [...memberIds(level, GATE)], sim = new Sim(level), warned: string[] = [];
    const barred = new BarredGates(sim, { held: () => held, warn: (m) => void warned.push(m) }), player = man(1, { x: 0, y: 0, z: 36 }, 'player');
    sim.add(player);
    for (const s of level.spawns.enemies) sim.add(man(s.id, s.pos));
    const keepers = new GateKeepers(barred.facts(), () => sim.actors, sim.physics);
    const run = (s: number) => { for (let i = 0; i < Math.round(s / FIXED_DT); i++) { sim.step(emptyInput(), FIXED_DT); barred.step(); keepers.step({ pos: player.pos, alive: true }, FIXED_DT); } };
    const line = () => { const v = keepers.view([])!; return [v.fallen, v.total, v.living.map((l) => l.id), v.open]; };
    run(0.1);
    expect(line()).toEqual([0, ids.length, ids, false]);
    for (const id of ids) (sim.actors.find((a) => a.id === id) as Man).life = 0;
    run(LIFT_CLEAR_S + 2);
    expect(line(), 'nobody of them is there yet: no mark').toEqual([ids.length - 1, ids.length, [], false]);
    const wraith = man(202, { x: 5, y: 0, z: 40 });
    sim.add(wraith);
    run(0.1);
    expect(line()).toEqual([ids.length - 1, ids.length, [202], false]);
    wraith.life = 0;
    run(LIFT_CLEAR_S + 1);
    expect(line(), 'others may still fight').toEqual([ids.length - 1, ids.length, [], false]);
    held = [];
    run(LIFT_CLEAR_S - 0.1);
    expect(barred.isOpen(GATE.id)).toBe(false);
    run(0.2);
    expect([barred.isOpen(GATE.id), line(), warned]).toEqual([true, [ids.length, ids.length, [], true], []]);
  });

  it('two gates of one court and group that wait for different people by `only` do not lift together', () => {
    const lv = makeLevel(3, { ...GATE, keepers: undefined, groups: [40], only: [101] });
    lv.barredGates!.push({ ...GATE, id: 8, keepers: undefined, bar: [box3(20, 0, 50, 24, 4, 50.5)], groups: [40], only: [102] });
    for (const e of lv.spawns.enemies) e.groupId = 40;
    const r = rig(null, lv);
    r.at(0, 36);
    r.kill(101);
    r.run(LIFT_CLEAR_S + 0.1);
    expect([r.barred.isOpen(7), r.barred.isOpen(8)]).toEqual([true, false]);
    r.kill(102);
    r.run(LIFT_CLEAR_S + 0.1);
    expect(r.barred.isOpen(8)).toBe(true);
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

  it('a gate this map does not have stays in the save', () => {
    const b = rig({ ...rig().save(), reached: [99] });
    expect([b.line(), b.keepers.reachedIds()]).toEqual([null, [99]]);
  });
});

// The user: "…or that you must clear all enemies to open the gates."
describe('a court without keepers', () => {
  const COURT: BarredGate = { ...GATE, keepers: undefined };
  /** Three who hold the gate, and a man of another group in the same court (a gallery's), who does not. */
  const court = (): Level => {
    const l = makeLevel(3, COURT);
    l.spawns.enemies.push({ id: 190, kind: 'ninja', pos: { x: 10, y: 0, z: 20 }, yaw: 0, groupId: 77 });
    return l;
  };
  const says = (r: ReturnType<typeof rig>) => { const v = r.keepers.view([]); return v && [v.says, v.living.map((l) => l.id), v.open]; };

  it('nothing before he has reached the gate; then how many it still waits for, the others in the court never; the last one is marked', () => {
    const r = rig(null, court());
    r.run(1);
    expect(says(r)).toBeNull();
    r.at(0, 40);
    expect(says(r)).toEqual([{ kind: 'all', left: 3 }, [], false]);
    r.kill(190);
    r.run();
    expect(says(r)).toEqual([{ kind: 'all', left: 3 }, [], false]);
    r.kill(101);
    r.run();
    expect(says(r)).toEqual([{ kind: 'all', left: 2 }, [], false]);
    r.kill(103);
    r.run();
    expect(says(r)).toEqual([{ kind: 'all', left: 1 }, [102], false]);
    r.kill(102);
    r.run(LIFT_CLEAR_S + 0.1);
    expect([says(r), r.shut()]).toEqual([[{ kind: 'all', left: 0 }, [], true], false]);
    r.run(OPEN_S + 0.1);
    expect(says(r)).toBeNull();
  });

  it('an emptied court, in the second before its gate lifts, does not cover the next gate’s line; that it is open is told all the same (Sol)', () => {
    const l = makeLevel(3, COURT);
    l.barredGates!.push({ ...COURT, id: 8, bar: [box3(8, 0, 50, 12, 4, 50.5)], groups: [78] });
    l.spawns.enemies.push({ id: 191, kind: 'ninja', pos: { x: 30, y: 0, z: 0 }, yaw: 0, groupId: 78 });
    const r = rig(null, l);
    const line = () => { const v = r.keepers.view([]); return v && [v.gateId, v.open ? 'open' : v.says?.kind === 'all' && v.says.left]; };
    r.at(3, 40); // (nearer to 7 than to 8, both reached)
    expect([line(), r.keepers.reachedIds()]).toEqual([[7, 3], [7, 8]]);
    r.kill(101); r.kill(102); r.kill(103);
    r.run(LIFT_CLEAR_S / 2);
    expect([line(), r.shut()]).toEqual([[8, 1], true]);
    r.run(LIFT_CLEAR_S / 2 + 0.1);
    expect([line(), r.shut()]).toEqual([[8, 1], false]);
    r.at(120, -120);
    expect(line()).toEqual([7, 'open']);
    r.run(OPEN_S);
    expect(line()).toBeNull();
  });

  it('the last one in hiding keeps his ambush for HIDDEN_S, then he is marked; at once when he shows himself; without a body never', () => {
    const r = rig(null, court());
    r.at(0, 40);
    const last = r.sim.actors.find((a) => a.id === 102) as Man & { inAmbush?: () => boolean; withdrawn?: () => boolean };
    const other = r.sim.actors.find((a) => a.id === 103) as Man;
    const marks = () => says(r)?.[1];
    last.inAmbush = () => true;
    r.run(HIDDEN_S + 1); // (three left: this time does not count)
    r.kill(101);
    r.kill(103);
    r.run(HIDDEN_S - 0.1);
    expect([marks(), says(r)?.[0]]).toEqual([[], { kind: 'all', left: 1 }]);
    other.life = 30; // somebody counts again: afresh
    r.run(0.2);
    r.kill(103);
    r.run(HIDDEN_S - 0.1);
    expect(marks()).toEqual([]);
    r.run(0.2);
    expect(marks()).toEqual([102]);
    last.withdrawn = () => true;
    r.run();
    expect(marks()).toEqual([]);
    const s = rig(null, court());
    s.at(0, 40);
    const his = s.sim.actors.find((a) => a.id === 102) as typeof last;
    his.inAmbush = () => true;
    s.kill(101);
    s.kill(103);
    s.run(1);
    his.inAmbush = () => false;
    s.run();
    expect(says(s)?.[1]).toEqual([102]);
  });

  it('discovered, and he is outside the court: the line only while he sees the gate or touches it; a keepers’ gate keeps its own', () => {
    const walled = (gate: BarredGate) => {
      const l = makeLevel(3, gate);
      l.solids.push({ id: 2, box: box3(-20, 0, 56, -4, 6, 57), material: 'rock' });
      return rig(null, l);
    };
    const r = walled(COURT);
    r.at(0, 62);
    expect(says(r)?.[0]).toEqual({ kind: 'all', left: 3 });
    r.at(-12, 62); // the wall stands between
    expect([says(r), r.keepers.reachedIds()]).toEqual([null, [7]]);
    r.at(0, 62);
    expect(says(r)?.[0]).toEqual({ kind: 'all', left: 3 });
    r.at(-15, 40); // in its court, the bar out of sight
    expect(says(r)?.[0]).toEqual({ kind: 'all', left: 3 });
    const k = walled(GATE);
    k.at(0, 62);
    k.at(-12, 62);
    expect(k.line()).toBe('0/3 [101,102,103]');
  });

  it('back from a death (`forget`): the same as after a load; the number holds for those in hiding as well', () => {
    const start = (saved: RunSave | null = null) => {
      const r = rig(saved, court());
      const last = r.sim.actors.find((a) => a.id === 102) as Man & { inAmbush?: () => boolean };
      last.inAmbush = () => true;
      return r;
    };
    const r = start();
    r.at(0, 40);
    r.kill(101);
    r.run();
    expect(says(r)).toEqual([{ kind: 'all', left: 2 }, [], false]); // (one of the two hides: he counts, nobody is marked)
    r.kill(103);
    r.run(HIDDEN_S + 0.1);
    expect(says(r)).toEqual([{ kind: 'all', left: 1 }, [102], false]);
    r.keepers.forget();
    expect([says(r), r.keepers.reachedIds()]).toEqual([null, [7]]);
    const b = start({ ...r.save(), killed: [101, 103] });
    b.at(0, 40);
    for (const after of [r, b]) {
      after.run(HIDDEN_S - 0.2);
      expect(says(after)).toEqual([{ kind: 'all', left: 1 }, [], false]);
      after.run(0.3);
      expect(says(after)).toEqual([{ kind: 'all', left: 1 }, [102], false]);
    }
  });

  it('never "0 left": not in the moment before the lift, nor when a gate is shut that has not counted yet', () => {
    const r = rig(null, court());
    r.at(0, 40);
    const seen: number[] = [];
    r.kill(101); r.kill(102); r.kill(103);
    for (let i = 0; i < 90; i++) { r.run(); const v = r.keepers.view([]); if (v?.says?.kind === 'all' && !v.open) seen.push(v.says.left); }
    expect([seen, says(r)]).toEqual([[], [{ kind: 'all', left: 0 }, [], true]]);
    for (const holders of [null, []]) {
      const g = { ...r.barred.facts()[0], open: false, shut: true, holders };
      const k = new GateKeepers([g], () => r.sim.actors, { lineOfSight: () => true });
      k.step({ pos: { x: 0, y: 0, z: 40 }, alive: true }, FIXED_DT);
      expect(k.view([])).toBeNull();
    }
  });

  it('one the gate gives up (gone from the court, with no way back) is not in the number either', () => {
    const l = court();
    // four walls outside the court, on searched ground
    [box3(65, 0, -46, 66, 6, -34), box3(74, 0, -46, 75, 6, -34), box3(65, 0, -46, 75, 6, -45), box3(65, 0, -35, 75, 6, -34)].forEach((box, i) => l.solids.push({ id: 20 + i, box, material: 'rock' }));
    const r = rig(null, l);
    r.at(0, 40);
    const a = r.sim.actors.find((q) => q.id === 102)!;
    a.pos.x = 70;
    r.run(AWAY_S - 1);
    expect(says(r)?.[0]).toEqual({ kind: 'all', left: 3 });
    r.run(2);
    expect([says(r)?.[0], r.barred.facts()[0].holders?.length]).toEqual([{ kind: 'all', left: 2 }, 2]);
  });

  it('a reload: he still knows of the gate, and the number is right; its dead are not kept as fallen keepers', () => {
    const a = rig(null, court());
    a.at(0, 40);
    a.kill(101);
    a.run();
    expect(a.keepers.fallenIds()).toEqual([]);
    const b = rig({ ...a.save(), killed: [101] }, court());
    b.at(40, -45);
    expect([says(b), b.news()]).toEqual([[{ kind: 'all', left: 2 }, [], false], 0]);
  });
});

// The user's gap: three killed from a stair outside the court, two more in hiding who rise only once he is in it, and not a word.
describe('the number told at once, when only those in hiding are left', () => {
  const COURT: BarredGate = { ...GATE, keepers: undefined, groups: [40] };
  type Lurker = Man & { inAmbush?: () => boolean; mood?: string };
  /** 101, 102 and 103 in sight, 104 and 105 in hiding. `far`: no gate is near. */
  const start = (gate = COURT, more: BarredGate[] = [], seals: ConstructorParameters<typeof GateKeepers>[4] = []) => {
    const l = makeLevel(0, gate);
    l.barredGates!.push(...more);
    l.spawns.enemies = [101, 102, 103, 104, 105].map((id, i) => ({ id, kind: 'ninja', pos: { x: i * 3 - 6, y: 0, z: -20 }, yaw: 0, groupId: 40 }));
    for (const g of more) l.spawns.enemies.push({ id: 191, kind: 'ninja', pos: { x: 80, y: 0, z: 0 }, yaw: 0, groupId: g.groups[0] });
    const r = rig(null, l);
    const one = (id: number) => r.sim.actors.find((a) => a.id === id) as Lurker;
    for (const id of [104, 105]) one(id).inAmbush = () => true;
    // (`rig` steps its own; this one only where a row needs seals)
    const k = seals.length ? new GateKeepers(r.barred.facts(), () => r.sim.actors, { lineOfSight: () => true }, [], seals) : r.keepers;
    const line = (q = k) => { const v = q.view([]); return v && [v.gateId, v.open ? 'open' : v.says?.kind === 'all' ? v.says.left : v.says?.kind, v.living.map((m) => m.id)]; };
    const fall = (...ids: number[]) => { for (const id of ids) r.kill(id); r.run(); };
    return { ...r, k, one, line, fall, far: () => r.at(120, -120) };
  };
  const TWO = [7, 2, []];

  it('he is far off and was never at the gate: nothing until the third falls, then the number in that step, for TOLD_S; the gate is not reached', () => {
    const r = start();
    r.far();
    for (const id of [101, 102]) {
      r.fall(id);
      expect(r.line()).toBeNull();
      r.run(1);
      expect(r.line()).toBeNull();
    }
    r.fall(103);
    expect([r.line(), r.keepers.reachedIds(), r.news()]).toEqual([TWO, [], 0]);
    r.run(TOLD_S - 0.1);
    expect(r.line()).toEqual(TWO);
    r.run(0.2);
    expect([r.line(), r.keepers.reachedIds(), r.news(), r.shut()]).toEqual([null, [], 0, true]);
  });

  it('he comes into the court after 3 s: gone at once, and it does not come back', () => {
    const r = start();
    r.far();
    r.fall(101, 102, 103);
    r.run(3);
    expect(r.line()).toEqual(TWO);
    r.at(0, 0);
    expect(r.line()).toBeNull();
    r.far();
    expect(r.line()).toBeNull();
  });

  it('he is in the court when the last in sight falls, the gate never reached: the full TOLD_S, also when he steps out and in again', () => {
    const r = start();
    r.at(0, 0);
    r.fall(101, 102, 103);
    expect(r.line()).toEqual(TWO);
    r.run(3);
    r.far();
    r.at(0, 0);
    r.run(TOLD_S - 3.2);
    expect([r.line(), r.keepers.reachedIds()]).toEqual([TWO, []]);
    r.run(0.3);
    expect(r.line()).toBeNull();
  });

  it('one of the hidden falls too: afresh, with the new number; one rises, or nobody is left: it ends', () => {
    const r = start();
    r.far();
    r.fall(101, 102, 103);
    r.run(TOLD_S - 1);
    r.fall(104);
    expect(r.line()).toEqual([7, 1, []]);
    r.run(TOLD_S - 0.1);
    expect(r.line()).toEqual([7, 1, []]);
    r.run(0.2);
    expect(r.line()).toBeNull();
    const up = start();
    up.far();
    up.fall(101, 102, 103);
    up.one(105).inAmbush = () => false;
    up.run();
    expect(up.line()).toBeNull();
    const none = start();
    none.far();
    none.fall(101, 102, 103);
    none.fall(104, 105);
    expect(none.line()).toBeNull();
    none.run(LIFT_CLEAR_S + 0.1);
    expect([none.line(), none.shut()]).toEqual([null, false]); // (it had ended before the lift)
  });

  it('every other line goes before it: a gate he is at, one just opened, a boss\u2019s seal; its time runs on meanwhile', () => {
    const next: BarredGate = { ...COURT, id: 8, bar: [box3(78, 0, 50, 82, 4, 50.5)], court: box3(60, -0.5, -50, 100, 3, 50), groups: [78] };
    const r = start(COURT, [next]);
    r.at(80, 40);
    expect(r.line()).toEqual([8, 1, [191]]);
    r.fall(101, 102, 103);
    expect(r.line()).toEqual([8, 1, [191]]);
    r.far();
    expect(r.line()).toEqual(TWO);
    r.at(80, 40);
    r.kill(191);
    r.run(LIFT_CLEAR_S + 0.1);
    expect(r.line()).toEqual([8, 'open', []]);
    r.run(OPEN_S);
    expect(r.line()).toEqual(TWO);
    r.run(TOLD_S - OPEN_S - LIFT_CLEAR_S);
    expect(r.line()).toBeNull();
    const s = start(COURT, [], [{ fortId: 1, boxes: [box3(118, 0, -120, 122, 5, -119)], name: 'the Bandit King' }]);
    const at = (z: number) => { s.k.step({ pos: { x: 120, y: 0, z }, alive: true }, FIXED_DT); return s.line(); };
    s.far();
    at(-140);
    s.fall(101, 102, 103);
    expect([at(-140), at(-123), at(-140)]).toEqual([TWO, [-1, 'boss', []], TWO]);
  });

  it('one the gate merely gives up, alive: no line', () => {
    const r = start();
    r.far();
    r.fall(101, 102);
    r.one(103).pos.y = -15; // (fallen out of the world)
    r.run(OUT_S + 1);
    expect([r.line(), r.barred.facts()[0].holders?.map((a) => a.id), r.one(103).hp() > 0]).toEqual([null, [104, 105], true]);
    r.fall(103); // (nor when he dies after that)
    expect(r.line()).toBeNull();
  });

  it('dead he sees nothing, and it does not go on when he is back; `forget` ends it as well', () => {
    const r = start();
    r.far();
    r.fall(101, 102, 103);
    (r.player as Man).life = 0;
    r.run();
    expect(r.line()).toBeNull();
    (r.player as Man).life = 30;
    r.run();
    expect(r.line()).toBeNull();
    const dead = start();
    dead.far();
    (dead.player as Man).life = 0;
    dead.fall(101, 102, 103); // (they fall while he lies there)
    (dead.player as Man).life = 30;
    dead.run();
    expect(dead.line()).toBeNull();
    const f = start();
    f.far();
    f.fall(101, 102, 103);
    f.keepers.forget();
    expect(f.line()).toBeNull();
    f.run();
    expect(f.line()).toBeNull();
    // (one who fell just before it is no news after it)
    const g = start();
    g.far();
    g.fall(101, 102);
    g.kill(103);
    g.keepers.forget();
    g.run();
    expect(g.line()).toBeNull();
  });

  it('with a `courtName` the line has it, told at once or at the gate; without one no such key', () => {
    const says = (gate: BarredGate) => {
      const r = start(gate);
      r.far();
      r.fall(101, 102, 103);
      const told = r.keepers.view([])?.says;
      r.at(0, 40);
      return [told, r.keepers.view([])?.says];
    };
    const named = { kind: 'all', left: 2, court: 'the garden' };
    expect(says({ ...COURT, courtName: 'the garden' })).toEqual([named, named]);
    for (const s of says(COURT)) expect(Object.keys(s!)).toEqual(['kind', 'left']);
  });

  it('the wait for the last one, in hiding: HIDDEN_S in the court; afresh when he steps out or dies, and after anybody near him was on alert (Sol)', () => {
    /** At the gate, 105 the only one left; somebody of no court stands by, on alert or not. */
    const last = () => {
      const r = start();
      const other = man(300, { x: 20, y: 0, z: 40 }) as Lurker;
      other.awareness = () => (other.mood ?? 'unaware') as ReturnType<Actor['awareness']>;
      r.sim.add(other);
      r.at(0, 40);
      r.fall(101, 102, 103, 104);
      return { ...r, other };
    };
    const NOT = [7, 1, []], MARK = [7, 1, [105]];
    const a = last();
    a.run(HIDDEN_S - 0.1);
    expect(a.line()).toEqual(NOT);
    a.run(0.1);
    expect(a.line()).toEqual(MARK);
    a.far(); // (he is in the court: the line goes with the player, the mark is there again when he is back)
    expect(a.line()).toBeNull();
    a.at(0, 40);
    expect(a.line()).toEqual(MARK);

    const b = last();
    b.run(HIDDEN_S - 0.5);
    b.at(0, 51); // (a moment outside, at the gate)
    b.at(0, 40);
    b.run(HIDDEN_S - 0.1);
    expect(b.line()).toEqual(NOT);
    b.run(0.2);
    expect(b.line()).toEqual(MARK);

    const c = last();
    c.run(HIDDEN_S - 0.1);
    c.other.mood = 'alert';
    c.run(1);
    expect(c.line()).toEqual(NOT);
    c.other.mood = 'suspicious';
    c.run(HIDDEN_S - 0.1);
    expect(c.line()).toEqual(NOT);
    c.run(0.2);
    expect(c.line()).toEqual(MARK);
    const far = last();
    far.other.mood = 'alert';
    Object.assign(far.other.pos, { x: 100, y: 0, z: 100 }); // (at his post a long way off: no fight)
    far.run(HIDDEN_S + 0.1);
    expect(far.line()).toEqual(MARK);

    const d = last();
    d.run(HIDDEN_S - 0.5);
    (d.player as Man).life = 0;
    d.run();
    (d.player as Man).life = 30;
    d.run(HIDDEN_S - 0.1);
    expect(d.line()).toEqual(NOT);
    d.run(0.2);
    expect(d.line()).toEqual(MARK);

    const e = last();
    e.run(1);
    e.one(105).inAmbush = () => false;
    e.run();
    expect(e.line()).toEqual(MARK); // risen: at once
    e.one(105).inAmbush = () => true;
    e.run(HIDDEN_S - 0.1);
    expect(e.line()).toEqual(NOT); // in hiding again: afresh
  });

  it('in the court with the last one in hiding, the gate never reached: once the wait is over the mark comes, and the line with it', () => {
    const r = start();
    r.at(0, 0);
    r.fall(101, 102, 103, 104);
    r.run(HIDDEN_S - 0.3);
    expect([r.line(), r.keepers.reachedIds()]).toEqual([null, []]); // (the number told at once is over)
    r.run(0.5);
    expect([r.line(), r.keepers.reachedIds()]).toEqual([[7, 1, [105]], []]);
    r.far();
    expect(r.line()).toBeNull();
  });

  it('three alive in the court, one of them unaware of him: nobody is marked (the lead)', () => {
    const r = start();
    r.fall(104, 105);
    r.at(0, 40);
    for (const id of [101, 102]) (r.one(id) as Actor).awareness = () => 'alert';
    r.run(HIDDEN_S + 1);
    expect(r.line()).toEqual([7, 3, []]);
  });
});

describe('the mark over one who holds the gate from outside its court', () => {
  const COURT: BarredGate = { ...GATE, keepers: undefined };
  /** East of gate 7's court another one, which waits for one man. */
  const NEXT: BarredGate = { ...COURT, id: 8, bar: [box3(78, 0, 50, 82, 4, 50.5)], court: box3(60, -0.5, -50, 100, 3, 50), groups: [78] };
  type Lurker = Man & { inAmbush?: () => boolean; withdrawn?: () => boolean };
  /** Enemy 102 stands in the open west of the court; `line` = [gate, left, marks], or 'open' for `left`. */
  const start = (gates = [COURT]) => {
    const l = makeLevel();
    l.barredGates = gates;
    if (gates.includes(NEXT)) l.spawns.enemies.push({ id: 191, kind: 'ninja', pos: { x: 80, y: 0, z: 0 }, yaw: 0, groupId: 78 });
    const r = rig(null, l);
    const him = r.sim.actors.find((a) => a.id === 102) as Lurker;
    Object.assign(him.pos, { x: -70, y: 0, z: 0 });
    const line = (k = r.keepers) => { const v = k.view([]); return v && [v.gateId, v.open ? 'open' : v.says?.kind === 'all' ? v.says.left : v.says?.kind, v.living.map((q) => q.id)]; };
    return { ...r, him, line, far: () => r.at(120, -120) };
  };

  it('none while the player is outside too; in the court at once; it stays with the line wherever he goes, until the man is back in the court', () => {
    const r = start();
    r.at(0, 62); // (before the gate, on its far side)
    r.run(1);
    expect(r.line()).toEqual([7, 3, []]);
    r.far();
    expect(r.line()).toBeNull();
    r.at(0, 40);
    expect(r.line()).toEqual([7, 3, [102]]);
    r.far();
    r.run(5);
    expect(r.line()).toEqual([7, 3, [102]]);
    Object.assign(r.him.pos, { x: -40, y: 0, z: 0 });
    r.run();
    expect(r.line()).toBeNull();
    Object.assign(r.him.pos, { x: -70, y: 0, z: 0 }); // out again, with the player still outside
    r.run(1);
    expect(r.line()).toBeNull();
    r.at(0, 40);
    expect(r.line()).toEqual([7, 3, [102]]);
  });

  it('two gates of one court: marked at the one, he stays so when the player comes to the other from outside', () => {
    const WEST: BarredGate = { ...COURT, id: 9, bar: [box3(-50.5, 0, -2, -50, 4, 2)] };
    const r = start([COURT, WEST]);
    r.at(0, 40);
    expect(r.line()).toEqual([7, 3, [102]]);
    expect(r.keepers.reachedIds()).toEqual([7]);
    r.at(-51.5, 0); // (before its bar, outside the court)
    expect(r.keepers.reachedIds()).toEqual([7, 9]);
    expect(r.line()).toEqual([9, 3, [102]]);
  });

  it('he dies out there: the mark is gone, and the number goes down', () => {
    const r = start();
    r.at(0, 40);
    r.far();
    r.kill(102);
    r.run();
    expect(r.line()).toBeNull();
    r.at(0, 40);
    expect(r.line()).toEqual([7, 2, []]);
  });

  it('before the player has reached the gate there is none, and none begins', () => {
    const r = start();
    r.at(0, 0);
    r.run(1);
    expect(r.line()).toBeNull();
    r.at(0, 62);
    expect(r.line()).toEqual([7, 3, []]);
  });

  it('one in hiding: never while others hold the gate too; as the last after HIDDEN_S with the player in the court, afresh each time he comes in; once marked he stays so', () => {
    const r = start();
    r.him.inAmbush = () => true;
    r.at(0, 40);
    r.run(HIDDEN_S + 1);
    expect(r.line()).toEqual([7, 3, []]);
    r.kill(101);
    r.kill(103);
    r.run(HIDDEN_S - 0.2);
    expect(r.line()).toEqual([7, 1, []]);
    r.far();
    r.run(HIDDEN_S + 1);
    expect(r.line()).toBeNull();
    r.at(0, 40);
    r.run(HIDDEN_S - 0.2);
    expect(r.line()).toEqual([7, 1, []]);
    r.run(0.3);
    expect(r.line()).toEqual([7, 1, [102]]);
    r.far();
    expect(r.line()).toEqual([7, 1, [102]]);
  });

  it('the last one, in hiding out there, no gate ever reached: marked by the wait alone, he stays so when the player leaves to look for him (Sol)', () => {
    const r = start();
    r.him.inAmbush = () => true;
    r.kill(101);
    r.kill(103);
    r.at(0, 0);
    r.run(HIDDEN_S - 0.2);
    expect(r.line()).toBeNull();
    r.run(0.4);
    expect([r.line(), r.keepers.reachedIds()]).toEqual([[7, 1, [102]], []]);
    r.far();
    r.run(5);
    expect(r.line()).toEqual([7, 1, [102]]);
    r.kill(102);
    r.run();
    expect(r.line()).toBeNull();
  });

  it('marked by the wait alone, he comes out of hiding with the player away: the mark ends there, no gate ever reached (Sol)', () => {
    const r = start();
    r.him.inAmbush = () => true;
    r.kill(101);
    r.kill(103);
    r.at(0, 0);
    r.run(HIDDEN_S + 0.2);
    r.far();
    expect([r.line(), r.keepers.reachedIds()]).toEqual([[7, 1, [102]], []]);
    r.him.inAmbush = () => false;
    r.run();
    expect(r.line()).toBeNull();
    r.run(2);
    expect(r.line()).toBeNull();
    r.at(0, 40); // (at the gate now: marked in plain sight, and that mark stays)
    expect(r.line()).toEqual([7, 1, [102]]);
    r.far();
    r.run(2);
    expect(r.line()).toEqual([7, 1, [102]]);
  });

  it('nothing is built anew per step while nobody falls, comes in or leaves (Sol)', () => {
    const r = start();
    let built = 0;
    const holders = [r.him] as Man[];
    for (const f of ['filter', 'map', 'slice', 'concat'] as const) Object.assign(holders, { [f]: (...a: unknown[]) => { built++; return (Array.prototype[f] as unknown as (...q: unknown[]) => unknown).apply(holders, a); } });
    const g = { ...r.barred.facts()[0], open: false, shut: true, holders, outsiders: new Set([102]) };
    const k = new GateKeepers([g], () => r.sim.actors, { lineOfSight: () => true });
    const step = (n: number) => { for (let i = 0; i < n; i++) k.step({ pos: { x: 0, y: 0, z: 40 }, alive: true }, FIXED_DT); };
    step(1);
    const Real = Set;
    vi.stubGlobal('Set', class<T> extends Real<T> { constructor(q?: Iterable<T> | null) { super(q); built++; } });
    try {
      step(60);
    } finally {
      vi.unstubAllGlobals();
    }
    expect([built, r.line(k)]).toEqual([0, [7, 1, [102]]]);
  });

  it('marked in plain sight, he goes into hiding out there: the mark is gone, and with it the line', () => {
    const r = start();
    r.at(0, 40);
    r.far();
    expect(r.line()).toEqual([7, 3, [102]]);
    r.him.inAmbush = () => true;
    r.run();
    expect(r.line()).toBeNull();
  });

  it('without a body no mark, and no line for its sake', () => {
    const r = start();
    r.at(0, 40);
    r.him.withdrawn = () => true;
    r.run();
    expect(r.line()).toEqual([7, 3, []]);
    r.far();
    expect(r.line()).toBeNull();
    r.him.withdrawn = () => false;
    r.run();
    expect(r.line()).toEqual([7, 3, [102]]);
  });

  it('another line that is due wins, that its gate is open and a boss\u2019s seal included; then the first returns', () => {
    const r = start([COURT, NEXT]);
    r.at(0, 40);
    expect(r.line()).toEqual([7, 3, [102]]);
    r.at(80, 40);
    expect(r.line()).toEqual([8, 1, [191]]);
    r.far();
    expect(r.line()).toEqual([7, 3, [102]]);
    r.at(80, 40);
    r.kill(191);
    r.run(LIFT_CLEAR_S + 0.1);
    expect(r.line()).toEqual([8, 'open', []]);
    r.run(OPEN_S);
    expect(r.line()).toEqual([7, 3, [102]]);
    const k = new GateKeepers(r.barred.facts(), () => r.sim.actors, { lineOfSight: () => true }, [7], [{ fortId: 1, boxes: [box3(118, 0, -120, 122, 5, -119)], name: 'the Bandit King' }]);
    const at = (x: number, z: number) => { k.step({ pos: { x, y: 0, z }, alive: true }, FIXED_DT); return r.line(k); };
    expect([at(0, 40), at(120, -123), at(120, -140)]).toEqual([[7, 3, [102]], [-1, 'boss', []], [7, 3, [102]]]);
  });

  it('`forget`: no mark until it begins again', () => {
    const r = start();
    r.at(0, 40);
    r.far();
    r.keepers.forget();
    r.run(1);
    expect(r.line()).toBeNull();
    r.at(0, 40);
    expect(r.line()).toEqual([7, 3, [102]]);
  });

  it('a gate with keepers: exactly as before, and it calls nobody outside', () => {
    const r = rig();
    Object.assign(r.sim.actors.find((a) => a.id === 102)!.pos, { x: 70, y: 0, z: 0 });
    r.at(0, 40);
    expect([r.line(), r.barred.facts()[0].outsiders.size]).toEqual(['0/3 [101,102,103]', 0]);
    r.at(120, -120);
    expect(r.line()).toBeNull();
  });

  it('whom the gate calls outside: nobody before the first step, nor once it has lifted', () => {
    const r = start();
    const outside = () => [...r.barred.facts()[0].outsiders];
    expect(outside()).toEqual([]);
    r.run();
    expect(outside()).toEqual([102]);
    Object.assign(r.him.pos, { x: -52, y: 0, z: 0 }); // (just past the edge, nothing between)
    r.run();
    expect(outside()).toEqual([]);
    Object.assign(r.him.pos, { x: -70, y: 0, z: 0 });
    r.run();
    r.kill(101); r.kill(102); r.kill(103);
    r.run(LIFT_CLEAR_S + 0.1);
    expect([r.shut(), outside()]).toEqual([false, []]);
  });
});

describe('a court whose way in shuts behind him (BarredGate.shutsBehind)', () => {
  const IN: BarredGate = { ...GATE, id: 6, keepers: undefined, bar: [box3(-2, 0, -50.5, 2, 4, -50)], shutsBehind: box3(-50, -0.5, -42, 50, 3, 50) };
  const village = (): Level => ({ ...makeLevel(), barredGates: [IN, { ...GATE, keepers: undefined }] });
  const line = (r: ReturnType<typeof rig>) => { const v = r.keepers.view([]); return v && [v.gateId, v.says, v.living.map((l) => l.id)]; };

  it('while it stands open it says nothing, before it or in it; it speaks once its bars are solid, and not when it opens to him again', () => {
    const r = rig(null, village());
    for (const z of [-60, -50.2, -45]) {
      r.at(0, z);
      r.run(1);
      expect([line(r), r.keepers.reachedIds()]).toEqual([null, []]);
    }
    r.at(0, -41);
    r.run(SHUT_TIME_S - 0.1); // (swinging)
    expect([line(r), r.keepers.reachedIds()]).toEqual([null, []]);
    r.run(0.2);
    expect([line(r), r.keepers.reachedIds()]).toEqual([[6, { kind: 'all', left: 3 }, []], [6]]);
    r.at(0, -60);
    r.run(0.5);
    expect(line(r)?.[0]).toBe(6); // put back outside, before the shut gate
    r.run(1);
    expect(line(r)).toBeNull(); // (reached, but it stands open)
  });

  it('the wait for the last one in hiding starts when it shuts, not while it stands open', () => {
    const r = rig(null, village());
    (r.sim.actors.find((a) => a.id === 102) as Man & { inAmbush?: () => boolean }).inAmbush = () => true;
    r.kill(101);
    r.kill(103);
    r.at(0, -60);
    r.run(HIDDEN_S + 5);
    r.at(0, -41);
    r.run(SHUT_TIME_S + 0.2);
    expect(line(r)).toEqual([6, { kind: 'all', left: 1 }, []]);
    r.run(HIDDEN_S - 0.5);
    expect(line(r)?.[2]).toEqual([]);
    r.run(0.6);
    expect(line(r)?.[2]).toEqual([102]);
  });
});

describe('the seal of a boss who still stands', () => {
  const SEAL = [box3(-2, 0, 30, 2, 5, 31)];
  const fort = (id: number, seal: typeof SEAL | undefined, bossSpawnId: number) => ({ id, name: '', bounds: box3(0, 0, 0, 1, 1, 1), courtyard: box3(0, 0, 0, 1, 1, 1), entrances: [], bossSpawnId, seal });
  const boss = (id: number, b?: string): EnemySpawn => ({ id, kind: 'shogun', pos: { x: 0, y: 0, z: 0 }, yaw: 0, groupId: 90, ...(b ? { boss: b } : {}) }) as EnemySpawn;
  const stand = (seals = [{ fortId: 1, boxes: SEAL, name: 'the Bandit King' }], shut: () => boolean = () => true, clear = true) => {
    const k = new GateKeepers([], () => [], { lineOfSight: () => clear }, [], seals, shut);
    return (z: number, alive = true) => { k.step({ pos: { x: 0, y: 0, z }, alive }, FIXED_DT); return [k.view([]), k.reachedIds()]; };
  };

  it('names him while the player stands at it; not from farther off, not through a wall, not dead, and it is not remembered', () => {
    const at = stand();
    const line = { gateId: -1, says: { kind: 'boss', name: 'the Bandit King' }, total: 1, fallen: 0, living: [], open: false };
    expect(at(30 - SEAL_M - 0.1)).toEqual([null, []]);
    expect(at(30 - SEAL_M + 0.1)).toEqual([line, []]);
    expect(at(28, false)).toEqual([null, []]);
    expect(stand(undefined, undefined, false)(25)).toEqual([null, []]);
    expect(stand(undefined, undefined, false)(29.7)).toEqual([line, []]); // touching it
  });

  it('nothing once it is open or while a boss fights', () => {
    let shut = true;
    const at = stand(undefined, () => shut);
    expect(at(28)[0]).not.toBeNull();
    shut = false;
    expect(at(28)[0]).toBeNull();
  });

  it('the level’s seals: with each boss’s own name; none for a closed arena or a fort without one', () => {
    const l = { forts: [fort(1, SEAL, 900), fort(2, SEAL, 901), fort(3, SEAL, -1), fort(4, undefined, 902)], spawns: { player: { x: 0, y: 0, z: 0 }, playerYaw: 0, enemies: [boss(900, 'banditKing'), boss(901, 'dragonEmpress'), boss(902)] } } as unknown as Level;
    expect(sealsOf(l).map((s) => [s.fortId, s.name])).toEqual([[1, 'the Bandit King'], [2, 'the Dragon Empress']]);
  });
});

it('never two at once: the nearest shut gate speaks', () => {
  const r = rig();
  const k = new GateKeepers(r.barred.facts(), () => r.sim.actors, { lineOfSight: () => true }, [], [{ fortId: 1, boxes: [box3(-2, 0, 40, 2, 5, 41)], name: 'the Bandit King' }]);
  const at = (z: number) => { k.step({ pos: { x: 0, y: 0, z }, alive: true }, FIXED_DT); return k.view([])?.gateId; };
  expect([at(38), at(44), at(47)]).toEqual([-1, -1, 7]);
});

describe('the palace’s own gates', () => {
  it('a real white assassin, the last one of the forecourt and still in hiding: no mark for HIDDEN_S, then his (Sol)', { timeout: 240_000 }, () => {
    const level = buildJourney(1);
    const gate = level.barredGates!.find((g) => g.id === 8)!;
    // (well out of the whites' trigger, and nearer to this gate than to the one behind him, at the head of the garden's great stair)
    const x = (gate.court.min.x + gate.court.max.x) / 2, z = gate.bar[0].min.z - 12;
    const sim = new Sim(level);
    level.spawns.player = { x, y: sim.physics.groundHeight(x, z, gate.court.min.y + 2).y, z };
    const barred = new BarredGates(sim, { warn: () => undefined });
    const player = components.createPlayer(sim, level);
    components.spawnSome(sim, level, level.spawns.enemies.filter((e) => e.id === 3035));
    const keepers = new GateKeepers(barred.facts(), () => sim.actors, sim.physics, [8]);
    const white = sim.actors.find((a) => a.id === 3035) as Actor & { inAmbush(): boolean };
    const run = (seconds: number) => {
      for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) {
        sim.step(emptyInput(), FIXED_DT);
        barred.step();
        keepers.step({ pos: player.pos, alive: player.alive() }, FIXED_DT);
      }
      const v = keepers.view([]);
      return [v?.gateId, v?.says, v?.living.map((l) => l.id), white.inAmbush()];
    };
    const ONE = { kind: 'all', left: 1, court: 'the forecourt' };
    expect(run(0.1)).toEqual([8, ONE, [], true]);
    expect(run(HIDDEN_S - 0.5)).toEqual([8, ONE, [], true]);
    expect(run(1)).toEqual([8, ONE, [3035], true]);
    // back from a death he hides as before, and has his ten seconds again; the gate stays discovered
    keepers.forget();
    expect(run(HIDDEN_S - 0.5)).toEqual([8, ONE, [], true]);
    expect(run(1)).toEqual([8, ONE, [3035], true]);
  });

  it('each says exactly how many it waits for: its members, and nobody from the galleries and wall tops', { timeout: 240_000 }, () => {
    const level = buildJourney(1), sim = new Sim(level);
    const barred = new BarredGates(sim, { warn: () => undefined });
    components.createPlayer(sim, level);
    components.spawnEnemies(sim, level);
    const keepers = new GateKeepers(barred.facts(), () => sim.actors, sim.physics, [], sealsOf(level));
    const tell: string[] = [];
    let others = 0;
    expect(barred.facts().length).toBeGreaterThan(6);
    for (let i = 0; i < 30; i++) { sim.step(emptyInput(), FIXED_DT); barred.step(); }
    for (const g of barred.facts()) {
      if (g.def.shutsBehind) continue; // (it stands open until its room's alarm: the line speaks of the room's way out)
      if (g.def.bar[0].min.z < 740) continue; // (not the palace's, which begins at z 752: the sakura maze's toll gate names its keepers one by one, `sakuraKeepers.test.ts`)
      const b = g.def.bar[0], c = g.def.court, him = { x: (b.min.x + b.max.x) / 2, y: b.min.y + 0.5, z: (b.min.z + b.max.z) / 2 };
      keepers.step({ pos: him, alive: true }, FIXED_DT);
      const v = keepers.view([])!;
      const members = memberIds(level, g.def);
      if (g.def.keepers) { // (gatekeepers: every one is marked at once, and the line counts the fallen: "Defeat the gatekeepers: 0 of 4")
        expect([v.gateId, v.says, v.total, v.fallen, v.living.map((l) => l.id).sort((a, b) => a - b)], `gate ${g.def.id}`).toEqual([g.def.id, undefined, members.size, 0, [...members].sort((a, b) => a - b)]);
        tell.push(`${g.def.id}: ${members.size} gatekeepers`);
        continue;
      }
      expect([v.gateId, v.says, v.living.length], `gate ${g.def.id}`).toEqual([g.def.id, { kind: 'all', left: members.size, court: g.def.courtName }, members.size === 1 ? expect.any(Number) : 0]);
      const besides = sim.actors.filter((a) => a.faction === 'enemy' && !members.has(a.id) && a.pos.x > c.min.x && a.pos.x < c.max.x && a.pos.z > c.min.z && a.pos.z < c.max.z).length;
      others += besides;
      tell.push(`${g.def.id}: ${members.size} (+${besides} who don't count)`);
    }
    console.log(`GATES ${tell.join(', ')}`);
    expect(others, 'some court has men who do not count').toBeGreaterThan(0);
    const g = barred.facts().find((f) => f.holders)!, one = sim.actors.find((a) => a.id === g.holders![0].id)!, was = g.holders!.length;
    const p = sim.actors.find((a) => a.faction === 'player')!, prev = { ...p.pos };
    Object.assign(p.pos, { x: one.pos.x, y: one.pos.y, z: one.pos.z - 2 });
    try { one.receiveHit({ attackerId: 1, kind: 'heavy', damage: 9999, knockback: { x: 0, y: 0, z: 0 }, pos: { ...one.pos }, heavy: true }, sim.context(emptyInput(), FIXED_DT)); } finally { Object.assign(p.pos, prev); }
    barred.step();
    expect(g.holders!.length).toBe(was - 1);
  });
});
