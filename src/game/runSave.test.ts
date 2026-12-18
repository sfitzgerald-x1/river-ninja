import { describe, expect, it } from 'vitest';
import type { EnemySpawn, GameEvents, Level } from '../core/contract';
import { EventBus } from '../core/events';
import { RunTracker } from './run';
import {
  RunStore,
  applySaveToLevel,
  fortGroups,
  isPractice,
  levelKey,
  parseSave,
  readRecord,
  persistableKilled,
  saveKey,
  serializeSave,
  type RunSave,
  type SaveStorage,
} from './runSave';

class MemStorage implements SaveStorage {
  readonly map = new Map<string, string>();
  reads = 0;
  writes = 0;
  getItem(k: string): string | null {
    this.reads++;
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.writes++;
    this.map.set(k, v);
  }
  removeItem(k: string): void {
    this.writes++;
    this.map.delete(k);
  }
}

const KEY = { level: 'ascent', seed: 3 };
function sample(over: Partial<RunSave> = {}): RunSave {
  return {
    v: 1,
    level: 'ascent',
    seed: 3,
    shrine: 7,
    shrines: [4, 7],
    pose: { x: 10, y: 2, z: -5, yaw: 1.2 },
    time: 734.5,
    kills: 41,
    deaths: 3,
    bosses: 2,
    beaten: [{ fortId: 1, boss: 'banditKing' }, { fortId: 2, boss: 'dragonEmpress' }],
    rung: [1],
    abilities: ['berserk'],
    killed: [101, 102, 140],
    counted: [101, 102, 140, 201],
    spent: [3, 9],
    savedAt: 0,
    ...over,
  };
}

const spawn = (id: number, groupId: number, extra: Partial<EnemySpawn> = {}): EnemySpawn => ({ id, kind: 'ninja', pos: { x: id, y: 0, z: 0 }, yaw: 0, groupId, ...extra });
function fortLevel(): Level {
  const box = { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } };
  return {
    forts: [
      { id: 1, name: 'Camp', bounds: box, courtyard: box, entrances: [], bossSpawnId: 500, seal: [box] },
      { id: 2, name: 'Court', bounds: box, courtyard: box, entrances: [], bossSpawnId: 600, seal: [box] },
    ],
    spawns: {
      player: { x: 0, y: 0, z: 0 },
      playerYaw: 0,
      enemies: [
        spawn(101, 1), // an ordinary road squad
        spawn(102, 1),
        spawn(500, 50, { kind: 'shogun', boss: 'banditKing', fortId: 1 }),
        spawn(501, 50), // the King's seated henchmen (his groupId)
        spawn(502, 50),
        spawn(600, 60, { kind: 'shogun', boss: 'dragonEmpress', fortId: 2 }),
        spawn(601, 60), // her guards
      ],
    },
    pickups: [
      { id: 3, pos: { x: 0, y: 0, z: 0 } },
      { id: 4, pos: { x: 0, y: 0, z: 0 } },
    ],
  } as unknown as Level;
}

describe('run save', () => {
  it('round-trips: serialize then parse gives the same run', () => {
    const s = sample();
    const back = parseSave(serializeSave(s), KEY);
    expect(back).toEqual({ ...s, rev: 0, session: '' }); // (rev / session are stamped by the store)
    // through the store
    const mem = new MemStorage();
    const store = new RunStore(mem, KEY, false, () => 1234);
    expect(store.write(s)).toBe(true);
    expect(mem.map.has(saveKey(KEY))).toBe(true);
    expect(store.load()).toEqual({ ...s, savedAt: 1234, rev: 1, session: store.session });
  });

  it('rejects another level / seed, another version and corrupt data', () => {
    const raw = serializeSave(sample());
    expect(parseSave(raw, { level: 'ascent', seed: 4 })).toBeNull();
    expect(parseSave(raw, { level: 'valley', seed: 0 })).toBeNull();
    expect(parseSave(serializeSave({ ...sample(), v: 2 as 1 }), KEY)).toBeNull();
    expect(parseSave('{not json', KEY)).toBeNull();
    expect(parseSave(JSON.stringify({ ...sample(), time: 'x' }), KEY)).toBeNull();
    expect(parseSave(null, KEY)).toBeNull();
  });

  it('the key follows the level and seed the page loads', () => {
    expect(levelKey(new URLSearchParams(''))).toEqual({ level: 'valley', seed: 0 });
    expect(levelKey(new URLSearchParams('level=ascent'))).toEqual({ level: 'ascent', seed: 1 });
    expect(levelKey(new URLSearchParams('level=ascent&seed=5'))).toEqual({ level: 'ascent', seed: 5 });
    expect(levelKey(new URLSearchParams('test=1'))).toEqual({ level: 'test', seed: 0 });
    expect(saveKey({ level: 'ascent', seed: 5 })).not.toBe(saveKey({ level: 'ascent', seed: 6 }));
  });

  it('practice starts never read or write the save', () => {
    expect(isPractice(new URLSearchParams('at=arena2'))).toBe(true);
    expect(isPractice(new URLSearchParams('at=nonsense'))).toBe(true);
    expect(isPractice(new URLSearchParams('level=ascent'))).toBe(false);
    const mem = new MemStorage();
    mem.map.set(saveKey(KEY), serializeSave(sample()));
    const store = new RunStore(mem, KEY, true);
    mem.reads = 0;
    mem.writes = 0;
    expect(store.load()).toBeNull();
    expect(store.write(sample())).toBe(false);
    store.clear();
    expect(store.active).toBe(false);
    expect(mem.reads).toBe(0);
    expect(mem.writes).toBe(0);
    expect(mem.map.has(saveKey(KEY))).toBe(true); // the real run's save is untouched
  });

  it('a victory clears the save and nothing writes it back', () => {
    const mem = new MemStorage();
    const store = new RunStore(mem, KEY, false);
    const bus = new EventBus<GameEvents>();
    const run = new RunTracker(bus, () => 1, () => '', () => 0, 2, { resumeOnDeath: true });
    bus.on('runEnd', (e) => e.result.completed && store.clear());
    run.start();
    run.restore({ time: 100, kills: 5, deaths: 1, bosses: 3, counted: [] });
    store.write(sample());
    expect(mem.map.has(saveKey(KEY))).toBe(true);
    bus.emit('bossDefeated', { enemyId: 9, fortId: 4, boss: 'shogun' });
    run.step(1 / 60);
    expect(run.view().state).toBe('won');
    expect(new RunStore(mem, KEY, false).load()).toBeNull(); // cleared: a tombstone, no run
    expect(readRecord(mem.map.get(saveKey(KEY)) ?? null, KEY).kind).toBe('cleared');
    expect(store.write({ ...sample(), time: 999 })).toBe(false); // the pagehide after the victory
    expect(new RunStore(mem, KEY, false).load()).toBeNull();
  });

  it('?newrun clears without closing; the New run button closes', () => {
    const mem = new MemStorage();
    mem.map.set(saveKey(KEY), serializeSave(sample()));
    const a = new RunStore(mem, KEY, false);
    a.clear(false);
    expect(a.load()).toBeNull();
    expect(a.write(sample())).toBe(true);
    a.clear();
    expect(a.write(sample())).toBe(false);
  });

  it('an unload flush right after an event save still lands a changed snapshot; identical snapshots are deduped', () => {
    let t = 0;
    const mem = new MemStorage();
    const store = new RunStore(mem, KEY, false, () => t);
    expect(store.write(sample())).toBe(true); // the event save (a shrine, say)
    t = 900; // a reload 900 ms later: newer clock, one more kill, one more spent pickup
    const newer = sample({ time: 735.4, kills: 42, counted: [101, 102, 140, 201, 202], spent: [3, 9, 11] });
    expect(store.write(newer)).toBe(true);
    expect(store.load()).toMatchObject({ time: 735.4, kills: 42, spent: [3, 9, 11] });
    mem.writes = 0;
    t = 950;
    expect(store.write(newer)).toBe(false); // pagehide after visibility-hidden: nothing changed, nothing rewritten
    expect(mem.writes).toBe(0);
    expect(store.write({ ...newer, time: 735.5 })).toBe(true);
  });

  it('two tabs: a stale tab unload never rolls the save back (the reviewer repro)', () => {
    const mem = new MemStorage();
    const stale = new RunStore(mem, KEY, false, () => 0, 'tab-A');
    const live = new RunStore(mem, KEY, false, () => 0, 'tab-B');
    expect(stale.load()).toBeNull();
    expect(stale.write(sample({ time: 11, bosses: 0, beaten: [], rung: [], shrine: null, shrines: [] }))).toBe(true);
    // tab B opens the run and plays on: 100 s, the first boss, a shrine
    expect(live.load()?.time).toBe(11);
    const ahead = sample({ time: 100, bosses: 1, beaten: [{ fortId: 1, boss: 'banditKing' }], rung: [], shrine: 4, shrines: [4] });
    expect(live.write(ahead)).toBe(true);
    // tab A unloads with its old snapshot: refused, and A turns stale
    expect(stale.write(sample({ time: 11.5, bosses: 0, beaten: [], rung: [], shrine: null, shrines: [] }))).toBe(false);
    expect(stale.isStale).toBe(true);
    expect(new RunStore(mem, KEY, false).load()).toMatchObject({ time: 100, bosses: 1, shrine: 4 });
    // the live tab keeps saving
    expect(live.write({ ...ahead, time: 120 })).toBe(true);
  });

  it('two tabs: a stale tab never resurrects a cleared run (victory / New run tombstone)', () => {
    const mem = new MemStorage();
    const a = new RunStore(mem, KEY, false, () => 0, 'tab-A');
    const b = new RunStore(mem, KEY, false, () => 0, 'tab-B');
    expect(a.write(sample({ time: 50 }))).toBe(true);
    expect(b.load()?.time).toBe(50);
    expect(a.load()?.time).toBe(50);
    b.clear(); // tab B wins the run: the save is cleared (tombstone)
    expect(new RunStore(mem, KEY, false).load()).toBeNull();
    expect(a.write(sample({ time: 60 }))).toBe(false); // tab A's pagehide
    expect(a.isStale).toBe(true);
    expect(new RunStore(mem, KEY, false).load()).toBeNull();
    // a save removed outright (no tombstone) after A read it is not recreated either
    const mem2 = new MemStorage();
    const c = new RunStore(mem2, KEY, false, () => 0, 'tab-C');
    c.write(sample({ time: 5 }));
    mem2.map.clear();
    expect(c.write(sample({ time: 6 }))).toBe(false);
    // but a NEW page after the clear (it read the tombstone) starts a fresh run that saves
    const fresh = new RunStore(mem, KEY, false, () => 0, 'tab-D');
    expect(fresh.load()).toBeNull();
    expect(fresh.write(sample({ time: 1, bosses: 0, beaten: [], rung: [], shrine: null, shrines: [] }))).toBe(true);
    // ?newrun clears with a tombstone and keeps saving in this tab; the old tab cannot write over the new run
    const old = new RunStore(mem, KEY, false, () => 0, 'tab-E');
    expect(old.load()?.time).toBe(1);
    const newrun = new RunStore(mem, KEY, false, () => 0, 'tab-F');
    newrun.load();
    newrun.clear(false);
    expect(newrun.write(sample({ time: 0.5, bosses: 0, beaten: [], rung: [], shrine: null, shrines: [] }))).toBe(true);
    expect(old.write(sample({ time: 2, bosses: 0, beaten: [], rung: [], shrine: null, shrines: [] }))).toBe(false);
    expect(new RunStore(mem, KEY, false).load()?.time).toBe(0.5);
  });

  it('the storage event makes a stale tab stale at once; its own writes do not', () => {
    const mem = new MemStorage();
    const a = new RunStore(mem, KEY, false, () => 0, 'tab-A');
    const b = new RunStore(mem, KEY, false, () => 0, 'tab-B');
    let staleCalls = 0;
    a.onStale = () => staleCalls++;
    a.write(sample({ time: 10 }));
    a.observe(saveKey(KEY), mem.map.get(saveKey(KEY))!); // (its own write echoed): nothing
    expect(a.isStale).toBe(false);
    b.load();
    b.write(sample({ time: 20 }));
    a.observe('some.other.key', mem.map.get(saveKey(KEY))!);
    expect(a.isStale).toBe(false);
    a.observe(saveKey(KEY), mem.map.get(saveKey(KEY))!);
    expect(a.isStale).toBe(true);
    expect(staleCalls).toBe(1);
    expect(a.active).toBe(false);
    // a tombstone from another tab, delivered by the event
    const c = new RunStore(mem, KEY, false, () => 0, 'tab-C');
    c.load();
    b.clear();
    c.observe(saveKey(KEY), mem.map.get(saveKey(KEY))!);
    expect(c.isStale).toBe(true);
  });

  it('a save whose boss count disagrees with its beaten forts is normalised (bosses = what the beaten forts prove)', () => {
    const over = parseSave(serializeSave(sample({ bosses: 3 })), KEY)!; // claims 3, beat 2
    expect(over.bosses).toBe(2);
    const under = parseSave(serializeSave(sample({ bosses: 0 })), KEY)!;
    expect(under.bosses).toBe(2);
    // out of order: the Empress without the King proves nothing (RunTracker's in-order rule)
    const gap = parseSave(serializeSave(sample({ bosses: 1, beaten: [{ fortId: 2, boss: 'dragonEmpress' }], rung: [1, 2] })), KEY)!;
    expect(gap.bosses).toBe(0);
    expect(gap.rung).toEqual([2]); // a bell can only be rung at a beaten fort
  });

  it('killed spawn ids are filtered on restore; a beaten fort loses its whole group and its seal', () => {
    const level = fortLevel();
    const removed = applySaveToLevel(level, { beaten: [{ fortId: 1, boss: 'banditKing' }], killed: [101], spent: [3] });
    const ids = level.spawns.enemies.map((e) => e.id);
    expect(ids).toEqual([102, 600, 601]);
    expect(removed.sort()).toEqual([101, 500, 501, 502]);
    expect(level.forts[0].seal).toBeUndefined();
    expect(level.forts[1].seal).toBeDefined();
    expect(level.pickups!.map((p) => p.id)).toEqual([4]);
  });

  it('escort ids are not persisted while their boss is unbeaten; once beaten the group is dead for good', () => {
    const level = fortLevel();
    const groups = fortGroups(level);
    expect([...groups[0].ids].sort()).toEqual([500, 501, 502]);
    expect([...groups[1].ids].sort()).toEqual([600, 601]);
    const killed = [101, 501, 601];
    expect(persistableKilled(killed, groups, new Set())).toEqual([101]);
    expect(persistableKilled(killed, groups, new Set([1]))).toEqual([101, 501]);
    // reload: the unbeaten Empress's guard comes back
    const fresh = fortLevel();
    applySaveToLevel(fresh, { beaten: [], killed: persistableKilled(killed, groups, new Set()), spent: [] });
    expect(fresh.spawns.enemies.map((e) => e.id)).toEqual([102, 500, 501, 502, 600, 601]);
  });
});

describe('run tracker: resume mode', () => {
  const hit = (bus: EventBus<GameEvents>, targetId: number) =>
    bus.emit('hit', { attackerId: 1, targetId, pos: { x: 0, y: 0, z: 0 }, damage: 9, kind: 'swipe', dir: { x: 1, y: 0, z: 0 }, killed: true, heavy: false });

  it('deaths increment per death (not per reload) and the clock never stops through the beat', () => {
    const bus = new EventBus<GameEvents>();
    const ends: unknown[] = [];
    bus.on('runEnd', (e) => ends.push(e));
    const run = new RunTracker(bus, () => 1, () => '', () => 0, 2, { resumeOnDeath: true });
    run.start();
    run.step(10);
    bus.emit('playerDied', { pos: { x: 0, y: 0, z: 0 } });
    bus.emit('playerDied', { pos: { x: 0, y: 0, z: 0 } }); // the same death: once
    expect(run.view().deaths).toBe(1);
    expect(run.falling).toBe(true);
    run.step(1);
    expect(run.takeResume()).toBe(false);
    expect(run.view().time).toBe(11); // still running through the beat
    run.step(1);
    expect(run.takeResume()).toBe(true);
    expect(run.takeResume()).toBe(false); // once
    expect(run.view()).toMatchObject({ state: 'running', time: 12, deaths: 1 });
    expect(ends).toHaveLength(0); // a death never ends the run
    bus.emit('playerDied', { pos: { x: 0, y: 0, z: 0 } });
    expect(run.view().deaths).toBe(2);
    // a reload restores the count; it does not add one
    const snap = run.snapshot();
    const bus2 = new EventBus<GameEvents>();
    const again = new RunTracker(bus2, () => 1, () => '', () => 0, 2, { resumeOnDeath: true });
    again.start();
    again.restore(snap);
    expect(again.view().deaths).toBe(2);
  });

  it('the timer continues from the saved time', () => {
    const bus = new EventBus<GameEvents>();
    const run = new RunTracker(bus, () => 1, () => '', () => 0, 2, { resumeOnDeath: true });
    run.start();
    run.restore({ time: 734.5, kills: 41, deaths: 3, bosses: 2, counted: [] });
    run.step(0.5);
    expect(run.view()).toMatchObject({ time: 735, kills: 41, deaths: 3, bosses: 2 });
    bus.emit('bossDefeated', { enemyId: 9, fortId: 3, boss: 'hollowRonin' }); // the next boss after two
    expect(run.view().bosses).toBe(3);
  });

  it('kill counting is unique per spawn id (a re-killed respawned escort adds nothing), kept across a reload', () => {
    const bus = new EventBus<GameEvents>();
    const run = new RunTracker(bus, () => 1, () => '', () => 0, 2, { resumeOnDeath: true });
    run.start();
    hit(bus, 601);
    hit(bus, 601);
    hit(bus, 602);
    expect(run.view().kills).toBe(2);
    const snap = run.snapshot();
    expect(snap.counted).toEqual([601, 602]);
    const bus2 = new EventBus<GameEvents>();
    const again = new RunTracker(bus2, () => 1, () => '', () => 0, 2, { resumeOnDeath: true });
    again.start();
    again.restore(snap);
    hit(bus2, 601);
    expect(again.view().kills).toBe(2);
    hit(bus2, 603);
    expect(again.view().kills).toBe(3);
  });

  it('Bandit King reinforcements are not farmable: kill one, resume, kill its replacement — the score is unchanged', () => {
    const bus = new EventBus<GameEvents>();
    const run = new RunTracker(bus, () => 1, () => '', () => 0, 2, { resumeOnDeath: true });
    run.start();
    hit(bus, 501); // a seated henchman (a spawn id): scores once
    expect(run.view().kills).toBe(1);
    hit(bus, 10_012); // a phase-wave reinforcement (runtime id, no stable key)
    const before = run.view().kills;
    expect(before).toBe(1);
    // die → resume: the fort group comes back fresh and the King calls the wave again, with new runtime ids
    bus.emit('playerDied', { pos: { x: 0, y: 0, z: 0 } });
    run.step(2);
    expect(run.takeResume()).toBe(true);
    hit(bus, 10_031); // its replacement
    hit(bus, 501); // the respawned henchman again
    expect(run.view().kills).toBe(before);
    // and from a restored snapshot (a reload) the same
    const again = new RunTracker(bus, () => 1, () => '', () => 0, 2, { resumeOnDeath: true });
    again.start();
    again.restore(run.snapshot());
    hit(bus, 10_012);
    expect(again.view().kills).toBe(before);
  });

  it('a victory with deaths names them on the end result and the share text', async () => {
    const { shareText } = await import('./run');
    const bus = new EventBus<GameEvents>();
    const run = new RunTracker(bus, () => 1, () => 'https://g.test/', () => 0, 2, { resumeOnDeath: true });
    run.start(3);
    bus.emit('playerDied', { pos: { x: 0, y: 0, z: 0 } });
    run.step(3);
    bus.emit('playerDied', { pos: { x: 0, y: 0, z: 0 } });
    run.step(3);
    bus.emit('bossDefeated', { enemyId: 9, fortId: 4, boss: 'shogun' });
    run.step(1 / 60);
    const v = run.view();
    expect(v.state).toBe('won');
    expect(v.result?.deaths).toBe(2);
    expect(shareText(v.result!)).toContain('· 2 deaths');
    expect(shareText({ ...v.result!, deaths: 0 })).toContain('not one death');
  });
});
