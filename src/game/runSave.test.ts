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
  /** Writes that touched another session's key (must stay 0 for plain saves). */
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
  get length(): number {
    return this.map.size;
  }
  key(i: number): string | null {
    return [...this.map.keys()][i] ?? null;
  }
}

/** Storage that throws on everything (private mode / blocked / quota). */
const brokenStorage: SaveStorage = {
  getItem: () => {
    throw new Error('SecurityError');
  },
  setItem: () => {
    throw new Error('QuotaExceededError');
  },
  removeItem: () => {
    throw new Error('SecurityError');
  },
  get length(): number {
    throw new Error('SecurityError');
  },
  key: () => {
    throw new Error('SecurityError');
  },
};

const fresh0 = (over: Partial<RunSave> = {}) => sample({ time: 11, bosses: 0, beaten: [], rung: [], shrine: null, shrines: [], ...over });
/** What a brand-new page would resume. */
const resumeOf = (mem: MemStorage) => new RunStore(mem, KEY, false, () => 0, 'probe').load();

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
    expect(back).toEqual({ ...s, rev: 0, session: '', runId: 'legacy', floor: 0 }); // (stamped by the store)
    const mem = new MemStorage();
    const store = new RunStore(mem, KEY, false, () => 1234, 'tab-A');
    expect(store.write(s)).toBe(true);
    expect([...mem.map.keys()]).toEqual([`${saveKey(KEY)}.tab-A`]); // its own key only
    expect(resumeOf(mem)).toEqual({ ...s, savedAt: 1234, rev: 1, session: 'tab-A', runId: store.runId, floor: 0 });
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

  it('the key follows the level and seed the page loads; other levels / seeds are never read', () => {
    expect(levelKey(new URLSearchParams(''))).toEqual({ level: 'valley', seed: 0 });
    expect(levelKey(new URLSearchParams('level=ascent'))).toEqual({ level: 'ascent', seed: 1 });
    expect(levelKey(new URLSearchParams('level=ascent&seed=5'))).toEqual({ level: 'ascent', seed: 5 });
    expect(levelKey(new URLSearchParams('test=1'))).toEqual({ level: 'test', seed: 0 });
    expect(saveKey({ level: 'ascent', seed: 5 })).not.toBe(saveKey({ level: 'ascent', seed: 6 }));
    const mem = new MemStorage();
    new RunStore(mem, { level: 'ascent', seed: 33 }, false, () => 0, 'x').write({ ...sample(), seed: 33 });
    expect(resumeOf(mem)).toBeNull(); // seed 33's key (prefix-alike) is not seed 3's
  });

  it('a pre-session save (the old shared key) still resumes, and is dropped once this session saves', () => {
    const mem = new MemStorage();
    mem.map.set(saveKey(KEY), serializeSave(sample({ time: 40 })));
    const s = new RunStore(mem, KEY, false, () => 0, 'tab-A');
    expect(s.load()?.time).toBe(40);
    s.write(sample({ time: 41 }));
    expect(mem.map.has(saveKey(KEY))).toBe(false);
    expect(resumeOf(mem)?.time).toBe(41);
  });

  it('practice starts never read or write the save', () => {
    expect(isPractice(new URLSearchParams('at=arena2'))).toBe(true);
    expect(isPractice(new URLSearchParams('at=nonsense'))).toBe(true);
    expect(isPractice(new URLSearchParams('level=ascent'))).toBe(false);
    const mem = new MemStorage();
    mem.map.set(`${saveKey(KEY)}.real`, serializeSave(sample()));
    const store = new RunStore(mem, KEY, true);
    mem.reads = 0;
    mem.writes = 0;
    expect(store.load()).toBeNull();
    expect(store.write(sample())).toBe(false);
    store.clear();
    expect(store.finish()).toBe(false);
    expect(store.active).toBe(false);
    expect(mem.reads).toBe(0);
    expect(mem.writes).toBe(0);
    expect(mem.map.size).toBe(1); // the real run's save is untouched
  });

  it('a victory clears the run it owns and nothing writes it back', () => {
    const mem = new MemStorage();
    const store = new RunStore(mem, KEY, false, () => 0, 'tab-A');
    const bus = new EventBus<GameEvents>();
    const run = new RunTracker(bus, () => 1, () => '', () => 0, 2, { resumeOnDeath: true });
    bus.on('runEnd', (e) => e.result.completed && store.finish());
    run.start();
    run.restore({ time: 100, kills: 5, deaths: 1, bosses: 3, counted: [] });
    store.write(sample());
    expect(resumeOf(mem)).not.toBeNull();
    bus.emit('bossDefeated', { enemyId: 9, fortId: 4, boss: 'shogun' });
    run.step(1 / 60);
    expect(run.view().state).toBe('won');
    expect(resumeOf(mem)).toBeNull(); // cleared: a tombstone, no run
    expect(readRecord(mem.map.get(store.ownKey) ?? null, KEY).kind).toBe('cleared');
    expect(store.write({ ...sample(), time: 999 })).toBe(false); // the pagehide after the victory
    expect(resumeOf(mem)).toBeNull();
  });

  it('a stale victory never erases the active run (the reviewer repro), before or after the storage event', () => {
    for (const eventFirst of [false, true]) {
      const mem = new MemStorage();
      const a = new RunStore(mem, KEY, false, () => 0, 'tab-A');
      a.write(fresh0()); // A: 11 s
      const b = new RunStore(mem, KEY, false, () => 0, 'tab-B');
      expect(b.load()?.time).toBe(11); // B loads A's 11 s save
      const ahead = sample({ time: 100, bosses: 1, beaten: [{ fortId: 1, boss: 'banditKing' }], rung: [], shrine: 4, shrines: [4] });
      a.write(ahead); // A advances to 100 s
      if (eventFirst) b.observe(a.ownKey, mem.map.get(a.ownKey)!);
      expect(b.finish()).toBe(false); // B wins: a stale victory writes no tombstone
      expect(resumeOf(mem)).toMatchObject({ time: 100, bosses: 1, shrine: 4 });
      expect(a.write({ ...ahead, time: 101 })).toBe(true); // and A plays on
      expect(resumeOf(mem)?.time).toBe(101);
    }
  });

  it('?newrun is an unconditional fresh start that keeps saving; the New run button closes', () => {
    const mem = new MemStorage();
    const old = new RunStore(mem, KEY, false, () => 0, 'tab-old');
    old.write(sample({ time: 500 })); // a far-along run in another tab
    const a = new RunStore(mem, KEY, false, () => 0, 'tab-A');
    expect(a.load()?.time).toBe(500);
    a.clear(false);
    expect(resumeOf(mem)).toBeNull();
    expect(a.write(fresh0({ time: 0.5 }))).toBe(true);
    expect(resumeOf(mem)?.time).toBe(0.5); // the new run, not the old far-along one
    expect(old.write(sample({ time: 501 }))).toBe(true); // the old tab (no event yet) writes only its own key …
    expect(resumeOf(mem)?.time).toBe(0.5); // … and that record is dead: below the new run's floor
    a.clear();
    expect(a.write(sample())).toBe(false);
  });

  it('an unload flush right after an event save still lands a changed snapshot; identical snapshots are deduped', () => {
    let t = 0;
    const mem = new MemStorage();
    const store = new RunStore(mem, KEY, false, () => t, 'tab-A');
    expect(store.write(sample())).toBe(true); // the event save (a shrine, say)
    t = 900; // a reload 900 ms later: newer clock, one more kill, one more spent pickup
    const newer = sample({ time: 735.4, kills: 42, counted: [101, 102, 140, 201, 202], spent: [3, 9, 11] });
    expect(store.write(newer)).toBe(true);
    expect(resumeOf(mem)).toMatchObject({ time: 735.4, kills: 42, spent: [3, 9, 11] });
    mem.writes = 0;
    t = 950;
    expect(store.write(newer)).toBe(false); // pagehide after visibility-hidden: nothing changed, nothing rewritten
    expect(mem.writes).toBe(0);
    expect(store.write({ ...newer, time: 735.5 })).toBe(true);
  });

  it('two tabs: a stale tab unload never rolls the run back', () => {
    const mem = new MemStorage();
    const stale = new RunStore(mem, KEY, false, () => 0, 'tab-A');
    const live = new RunStore(mem, KEY, false, () => 0, 'tab-B');
    expect(stale.load()).toBeNull();
    stale.write(fresh0());
    expect(live.load()?.time).toBe(11);
    const ahead = sample({ time: 100, bosses: 1, beaten: [{ fortId: 1, boss: 'banditKing' }], rung: [], shrine: 4, shrines: [4] });
    live.write(ahead);
    stale.write(fresh0({ time: 11.5 })); // its unload: its own key only
    expect(resumeOf(mem)).toMatchObject({ time: 100, bosses: 1, shrine: 4 });
    expect(live.write({ ...ahead, time: 120 })).toBe(true);
    expect(resumeOf(mem)?.time).toBe(120);
  });

  it("forced interleavings between B's read and set cannot lose A's revision (no shared key is ever written)", () => {
    // A saves between B's read and B's set
    const mem = new MemStorage();
    const a = new RunStore(mem, KEY, false, () => 0, 'tab-A');
    a.write(sample({ time: 50 }));
    const b = new RunStore(mem, KEY, false, () => 0, 'tab-B');
    b.load(); // B's read
    const aRev2 = sample({ time: 90, bosses: 2 });
    a.write(aRev2); // A's rev 2 lands
    b.write(sample({ time: 60 })); // B's set
    expect(parseSave(mem.map.get(a.ownKey)!, KEY)).toMatchObject({ rev: 2, time: 90 }); // A's revision intact
    expect(resumeOf(mem)?.time).toBe(90);
    // A clears between B's read and B's set
    const mem2 = new MemStorage();
    const a2 = new RunStore(mem2, KEY, false, () => 0, 'tab-A');
    a2.write(sample({ time: 50 }));
    const b2 = new RunStore(mem2, KEY, false, () => 0, 'tab-B');
    b2.load();
    expect(a2.finish()).toBe(true); // A owns the run: its victory clears it
    b2.write(sample({ time: 70 })); // B's late set (its own key, under the old floor)
    expect(readRecord(mem2.map.get(a2.ownKey)!, KEY).kind).toBe('cleared'); // A's tombstone intact
    expect(resumeOf(mem2)).toBeNull(); // the cleared run stays cleared
  });

  it('the storage event makes a tab stale when another tab is further along or cleared; never for its own key', () => {
    const mem = new MemStorage();
    const a = new RunStore(mem, KEY, false, () => 0, 'tab-A');
    let staleCalls = 0;
    a.onStale = () => staleCalls++;
    a.write(sample({ time: 10 }));
    a.observe(a.ownKey, mem.map.get(a.ownKey)!); // its own write echoed: nothing
    expect(a.isStale).toBe(false);
    const b = new RunStore(mem, KEY, false, () => 0, 'tab-B');
    b.load();
    b.write(sample({ time: 5 })); // behind A on the same run: A stays live
    a.observe(b.ownKey, mem.map.get(b.ownKey)!);
    expect(a.isStale).toBe(false);
    a.observe('some.other.key', mem.map.get(b.ownKey)!);
    expect(a.isStale).toBe(false);
    b.write(sample({ time: 20 })); // ahead of A
    a.observe(b.ownKey, mem.map.get(b.ownKey)!);
    expect(a.isStale).toBe(true);
    expect(staleCalls).toBe(1);
    expect(a.active).toBe(false);
    // a tombstone from another tab
    const c = new RunStore(mem, KEY, false, () => 0, 'tab-C');
    c.load();
    b.clear();
    c.observe(b.ownKey, mem.map.get(b.ownKey)!);
    expect(c.isStale).toBe(true);
  });

  it('loading garbage-collects dead records and superseded tombstones of other sessions', () => {
    const mem = new MemStorage();
    const old = new RunStore(mem, KEY, false, () => 0, 'tab-old');
    old.write(sample({ time: 300 }));
    const clearer = new RunStore(mem, KEY, false, () => 0, 'tab-clear');
    clearer.load();
    clearer.clear(); // New run
    const next = new RunStore(mem, KEY, false, () => 0, 'tab-next');
    expect(next.load()).toBeNull();
    expect(mem.map.has(old.ownKey)).toBe(false); // dead: collected
    expect(mem.map.has(clearer.ownKey)).toBe(true); // the newest clear stays until a live run carries its floor
    next.write(fresh0());
    new RunStore(mem, KEY, false, () => 0, 'tab-later').load();
    expect(mem.map.has(clearer.ownKey)).toBe(false);
    expect(resumeOf(mem)?.time).toBe(11);
  });

  it('private mode / quota failures never crash: the run just goes unsaved', () => {
    const s = new RunStore(brokenStorage, KEY, false, () => 0, 'tab-A');
    expect(s.load()).toBeNull();
    expect(s.write(sample())).toBe(false);
    expect(() => s.clear(false)).not.toThrow();
    expect(() => s.finish()).not.toThrow();
    expect(() => s.observe(s.ownKey, 'x')).not.toThrow();
    const none = new RunStore(null, KEY, false);
    expect(none.load()).toBeNull();
    expect(none.write(sample())).toBe(false);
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
