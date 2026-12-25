import { describe, expect, it } from 'vitest';
import type { EnemySpawn, GameEvents, Level } from '../core/contract';
import { EventBus } from '../core/events';
import { box3 } from '../core/math';
import { BossPowers, type PowerPlayer } from './bossPowers';
import { RunTracker } from './run';
import {
  RunStore,
  applySaveToLevel,
  fortGroups,
  bindPageLifecycle,
  isPractice,
  levelKey,
  levelShape,
  parseSave,
  resumePoseOf,
  heldBattles,
  persistableKilled,
  standing,
  wonBattles,
  provenWins,
  saveKey,
  serializeSave,
  type LockManagerLike,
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
};


/** A fake navigator.locks: one holder per name; `ifAvailable` callers get null while it is held. */
class FakeLocks implements LockManagerLike {
  readonly held = new Set<string>();
  request(name: string, _o: { ifAvailable: true }, cb: (lock: unknown) => Promise<void> | void): Promise<unknown> {
    if (this.held.has(name)) return Promise.resolve(cb(null));
    this.held.add(name);
    return Promise.resolve(cb({ name })).then(() => void this.held.delete(name));
  }
}
const flush = () => new Promise((r) => setTimeout(r, 0));

const fresh0 = (over: Partial<RunSave> = {}) => sample({ time: 11, bosses: 0, beaten: [], rung: [], shrine: null, shrines: [], ...over });
/** What a brand-new page would resume (read only). */
const resumeOf = (mem: MemStorage) => new RunStore(mem, KEY, false, new FakeLocks()).load();
/** A page: reads the save at boot, then asks for the writer lock. */
async function page(mem: MemStorage, locks: FakeLocks | null) {
  const store = new RunStore(mem, KEY, false, locks);
  const saved = store.load();
  const role = await store.acquire();
  return { store, saved, role };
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
  it('round-trips: serialize then parse gives the same run; the writer stamps a monotonic rev', async () => {
    const s = sample();
    expect(parseSave(serializeSave(s), KEY)).toEqual({ ...s, rev: 0 });
    const mem = new MemStorage();
    const { store, role } = await page(mem, new FakeLocks());
    expect(role).toBe('writer');
    expect(store.write(s)).toBe(true);
    expect(store.write({ ...s, time: 1 })).toBe(true);
    expect([...mem.map.keys()]).toEqual([saveKey(KEY)]); // the single key
    expect(resumeOf(mem)).toMatchObject({ ...s, time: 1, rev: 2, savedAt: expect.any(Number) });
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
    expect(levelKey(new URLSearchParams(''))).toEqual({ level: 'journey', seed: 1 }); // the journey is the default
    expect(levelKey(new URLSearchParams('level=valley'))).toEqual({ level: 'journey', seed: 1 }); // (a stale param)
    expect(levelKey(new URLSearchParams('level=ascent'))).toEqual({ level: 'journey', seed: 1 }); // (an old link)
    expect(levelKey(new URLSearchParams('level=ascent&seed=5'))).toEqual({ level: 'journey', seed: 5 });
    expect(levelKey(new URLSearchParams('test=1'))).toEqual({ level: 'test', seed: 0 });
    expect(saveKey({ level: 'ascent', seed: 5 })).not.toBe(saveKey({ level: 'ascent', seed: 6 }));
  });

  it('only the lock holder writes; a second tab plays unsaved, then resumes the latest save once the holder is gone', async () => {
    const mem = new MemStorage();
    const locks = new FakeLocks();
    const a = await page(mem, locks);
    expect(a.role).toBe('writer');
    a.store.write(fresh0());
    let readerToast = 0;
    const b = new RunStore(mem, KEY, false, locks);
    b.onReader = () => readerToast++;
    expect(b.load()?.time).toBe(11);
    expect(await b.acquire()).toBe('reader');
    expect(readerToast).toBe(1);
    expect(b.active).toBe(false);
    mem.writes = 0;
    expect(b.write(sample({ time: 999 }))).toBe(false);
    expect(b.clear()).toBe(false); // a reader cannot clear
    expect(b.finish()).toBe(false); // nor win the save away
    expect(mem.writes).toBe(0);
    const ahead = sample({ time: 100, bosses: 1, beaten: [{ fortId: 1, boss: 'banditKing' }], rung: [], shrine: 4, shrines: [4] });
    expect(a.store.write(ahead)).toBe(true); // A plays on
    // A closes (pagehide: final flush, then release); the next tab opened becomes the writer with A's latest
    a.store.write({ ...ahead, time: 101 });
    a.store.release();
    await flush();
    const c = await page(mem, locks);
    expect(c.role).toBe('writer');
    expect(c.saved).toMatchObject({ time: 101, bosses: 1, shrine: 4 });
    expect(c.store.write({ ...ahead, time: 102 })).toBe(true);
  });

  it('a page whose boot read went stale before it got the lock does not overwrite the newer save', async () => {
    const mem = new MemStorage();
    const locks = new FakeLocks();
    const a = await page(mem, locks);
    a.store.write(fresh0());
    const b = new RunStore(mem, KEY, false, locks);
    expect(b.load()?.time).toBe(11); // B reads while A still holds the lock …
    a.store.write(fresh0({ time: 30 })); // … A's last flush …
    a.store.release(); // … A closes
    await flush();
    let conflicts = 0;
    b.onConflict = () => conflicts++;
    expect(await b.acquire()).toBe('reader');
    expect(conflicts).toBe(1); // the game reloads and resumes 30 s
    expect(b.write(fresh0({ time: 12 }))).toBe(false);
    expect(resumeOf(mem)?.time).toBe(30);
    await flush();
    expect(locks.held.size).toBe(0); // the lock was handed back for the reloaded page
  });

  it('?newrun and victory in the holder; ?newrun in a reader starts fresh locally but cannot clear', async () => {
    const mem = new MemStorage();
    const locks = new FakeLocks();
    const a = await page(mem, locks);
    a.store.write(sample({ time: 500 }));
    // ?newrun in a second tab while A holds the lock: no effect on the save
    const r = new RunStore(mem, KEY, false, locks);
    expect(r.clear(false)).toBe(true); // pending: done only if it becomes the writer
    expect(await r.acquire()).toBe('reader');
    expect(resumeOf(mem)?.time).toBe(500);
    // victory in the holder clears; nothing writes it back
    expect(a.store.finish()).toBe(true);
    expect(resumeOf(mem)).toBeNull();
    expect(a.store.write(sample({ time: 999 }))).toBe(false);
    a.store.release();
    await flush();
    // ?newrun asked at boot, before the lock: the writer wipes the save once granted, then saves the new run
    const b0 = await page(mem, locks);
    b0.store.write(sample({ time: 700 }));
    b0.store.release();
    await flush();
    const n = new RunStore(mem, KEY, false, locks);
    n.clear(false);
    expect(await n.acquire()).toBe('writer');
    expect(resumeOf(mem)).toBeNull();
    expect(n.write(fresh0({ time: 0.5 }))).toBe(true);
    expect(resumeOf(mem)?.time).toBe(0.5);
    // the New run button in the writer: wipe and stop writing (the reload's pagehide must not write the old run back)
    expect(n.clear()).toBe(true);
    expect(n.write(sample())).toBe(false);
    expect(resumeOf(mem)).toBeNull();
  });

  describe('Start fresh on the map-update card is for the save it showed, and no other', () => {
    /** The card's page read 500 s while tab A held the lock; `ask` is what its Start fresh carries. */
    const cardAt500 = async () => {
      const mem = new MemStorage();
      const locks = new FakeLocks();
      const a = await page(mem, locks);
      a.store.write(sample({ time: 500 }));
      const card = await page(mem, locks);
      expect([card.role, card.saved?.time]).toEqual(['reader', 500]);
      const ask = card.store.freshRequest();
      card.store.release();
      return { mem, locks, a: a.store, ask };
    };

    it('another tab saved 901 s and closed since: the new page deletes nothing and loads 901 s', async () => {
      const { mem, locks, a, ask } = await cardAt500();
      a.write(sample({ time: 901 }));
      a.release();
      await flush();
      const n = new RunStore(mem, KEY, false, locks);
      expect(n.openNewRun(ask)).toBe(false);
      expect(n.load()?.time).toBe(901);
      expect(await n.acquire()).toBe('writer');
      expect(resumeOf(mem)?.time).toBe(901);
    });

    it('it saves between the new page opening and getting the lock: nothing deleted, and the page is told to reload', async () => {
      const { mem, locks, a, ask } = await cardAt500();
      const n = new RunStore(mem, KEY, false, locks);
      let conflicts = 0;
      n.onConflict = () => conflicts++;
      expect(n.openNewRun(ask)).toBe(true); // still 500 s
      a.write(sample({ time: 901 }));
      a.release();
      await flush();
      expect(await n.acquire()).toBe('reader');
      expect([conflicts, n.write(fresh0()), resumeOf(mem)?.time]).toEqual([1, false, 901]);
    });

    it('nothing saved since: that save goes and the fresh run is kept; a plain ?newrun takes whatever is there', async () => {
      const { mem, locks, a, ask } = await cardAt500();
      a.release();
      await flush();
      const n = new RunStore(mem, KEY, false, locks);
      expect(n.openNewRun(ask)).toBe(true);
      expect(await n.acquire()).toBe('writer');
      expect(resumeOf(mem)).toBeNull();
      expect(n.write(fresh0({ time: 3 }))).toBe(true);
      n.release();
      await flush();
      const plain = new RunStore(mem, KEY, false, locks);
      expect([plain.openNewRun(null), plain.openNewRun('1')]).toEqual([false, true]);
      await plain.acquire();
      expect(resumeOf(mem)).toBeNull();
    });
  });

  describe('read-only unless writing is proven safe', () => {
    const [AT, ASIDE] = [saveKey(KEY), `${saveKey(KEY)}.unread`];
    const stored = (time = 500) => {
      const mem = new MemStorage();
      mem.map.set(AT, serializeSave(sample({ time })));
      return mem;
    };
    /** A whole session that tries everything that writes; what storage holds after it, and why it was read-only. */
    const session = async (mem: MemStorage, ask: string | null = null) => {
      const before = new Map(mem.map);
      const store = new RunStore(mem, KEY, false, new FakeLocks());
      const why: string[] = [];
      store.onReader = (r) => void why.push(r);
      const fresh = store.openNewRun(ask);
      const saved = fresh ? null : store.load();
      const card = store.canKeep();
      const role = await store.acquire();
      const did = [store.write(sample({ time: 1, edition: 2, killed: [] })), store.clear(false), store.finish()];
      return { fresh, saved, card, role, did, why, same: JSON.stringify([...mem.map]) === JSON.stringify([...before]) };
    };
    const readOnly = { card: false, role: 'reader', did: [false, false, false], why: ['unsupported'], same: true };

    it('1. the test write failed, though later writes would work: no card, no edition written, nothing cleared', async () => {
      const mem = stored();
      const set = mem.setItem.bind(mem);
      let failed = false;
      mem.setItem = (k, v) => {
        if (!failed) {
          failed = true;
          throw new Error('quota');
        }
        set(k, v);
      };
      expect(await session(mem)).toMatchObject({ ...readOnly, saved: { time: 500 } }); // (the run itself goes on)
    });

    it('2. the slot could not be read, at startup or under the lock: never taken for an empty one', async () => {
      const mem = stored(901);
      const get = mem.getItem.bind(mem);
      mem.getItem = () => { throw new Error('blocked'); };
      expect(await session(mem)).toMatchObject({ ...readOnly, saved: null });
      expect(await session(mem, 's1abc-9')).toMatchObject({ ...readOnly, fresh: false, saved: null }); // the card's Start fresh
      // it fails only once the page asks for the lock
      mem.getItem = get;
      const n = new RunStore(mem, KEY, false, new FakeLocks());
      expect(n.openNewRun('1')).toBe(true);
      mem.getItem = () => { throw new Error('blocked'); };
      expect(await n.acquire()).toBe('reader');
      mem.getItem = get;
      expect([n.clear(false), resumeOf(mem)?.time]).toEqual([false, 901]);
    });

    it('3. a second unreadable record when the backup holds the first: both are kept, and nothing is written', async () => {
      const mem = new MemStorage();
      mem.map.set(AT, 'second');
      mem.map.set(ASIDE, 'first');
      expect(await session(mem)).toMatchObject({ ...readOnly, saved: null });
      expect(await session(mem, '1')).toMatchObject({ ...readOnly, fresh: true });
      // it turns up while this page is the writer
      mem.map.delete(AT);
      const { store } = await page(mem, new FakeLocks());
      expect(store.write(fresh0())).toBe(true);
      mem.map.set(AT, 'second');
      expect([store.write(fresh0({ time: 12 })), store.clear(false), store.finish()]).toEqual([false, false, false]);
      expect([mem.map.get(AT), mem.map.get(ASIDE)]).toEqual(['second', 'first']);
    });

    it('any single read failing, each in turn: the newer save another tab wrote keeps every byte', async () => {
      /** Another tab saves 901 s after this page read 500 s and before it has the lock; its `fail`-th read fails. */
      const race = async (kind: 'card' | 'resume', fail: number) => {
        const mem = stored();
        const card = new RunStore(mem, KEY, false, new FakeLocks());
        card.load();
        let reads = 0;
        const flaky: SaveStorage = {
          getItem: (k) => {
            if (++reads === fail) throw new Error('blocked');
            return mem.getItem(k);
          },
          setItem: (k, v) => mem.setItem(k, v),
          removeItem: (k) => mem.removeItem(k),
        };
        const n = new RunStore(flaky, KEY, false, new FakeLocks());
        if (kind === 'resume' || !n.openNewRun(card.freshRequest())) n.load();
        const newer = serializeSave(sample({ time: 901, rev: 7 }));
        mem.map.set(AT, newer);
        await n.acquire();
        n.write(fresh0());
        n.clear(false);
        n.finish();
        expect(mem.map.get(AT), `${kind}, read ${fail} of ${reads} failing`).toBe(newer);
        return reads;
      };
      for (const kind of ['card', 'resume'] as const) {
        const reads = await race(kind, 0); // (none fails)
        expect(reads).toBeGreaterThanOrEqual(2);
        for (let fail = 1; fail <= reads + 3; fail++) await race(kind, fail);
      }
    });

    it('one unreadable record is backed up, once, before the first write or clear; then the page saves as usual', async () => {
      for (const act of ['write', 'clear'] as const) {
        const mem = new MemStorage();
        mem.map.set(AT, '{"v":1,"time":735,"kil');
        const { store, saved, role } = await page(mem, new FakeLocks());
        expect([saved, role, mem.map.has(ASIDE)]).toEqual([null, 'writer', false]); // (looking changes nothing)
        expect(act === 'write' ? store.write(fresh0()) : store.clear(false)).toBe(true);
        expect(mem.map.get(ASIDE)).toBe('{"v":1,"time":735,"kil');
        expect(store.write(fresh0({ time: 12 }))).toBe(true);
        expect(resumeOf(mem)?.time).toBe(12);
      }
    });

    it('healthy storage: the card may be shown, the writer saves, clears and wins, and no other key is left behind', async () => {
      const mem = stored();
      const { store, saved, role } = await page(mem, new FakeLocks());
      expect([saved?.time, role]).toEqual([500, 'writer']);
      const asked = new RunStore(mem, KEY, false, new FakeLocks());
      asked.load();
      expect(asked.canKeep()).toBe(true);
      expect(new RunStore(mem, KEY, false, null).canKeep()).toBe(false); // no Web Locks: never written, never asked
      expect(store.write(sample({ time: 501, edition: 2 }))).toBe(true);
      expect(resumeOf(mem)).toMatchObject({ time: 501, edition: 2 });
      expect([...mem.map.keys()]).toEqual([AT]);
      expect(store.clear(false)).toBe(true);
      expect(mem.map.size).toBe(0);
      expect([store.write(fresh0()), store.finish(), mem.map.size]).toEqual([true, true, 0]);
    });

    it('a removal that fails is not reported as done', async () => {
      const mem = stored();
      const { store } = await page(mem, new FakeLocks());
      mem.removeItem = () => { throw new Error('blocked'); };
      expect([store.clear(false), store.finish(), resumeOf(mem)?.time]).toEqual([false, false, 500]);
    });
  });

  it('no navigator.locks fails closed: the save still loads (resume works) but is never written or cleared', async () => {
    // the reviewer repro: A at 100 s, B loads, A at 140 s, B would save 101 s; then A's victory clear and B resurrecting
    const mem = new MemStorage();
    mem.map.set(saveKey(KEY), serializeSave(sample({ time: 100 })));
    const reasons: string[] = [];
    const a = new RunStore(mem, KEY, false, null);
    a.onReader = (r) => void reasons.push(`A ${r}`);
    expect(a.load()?.time).toBe(100); // resume works
    const b = new RunStore(mem, KEY, false, null);
    b.onReader = (r) => void reasons.push(`B ${r}`);
    expect(b.load()?.time).toBe(100);
    expect(a.active).toBe(false); // read-only even before acquire() answers
    expect(await a.acquire()).toBe('reader');
    expect(await b.acquire()).toBe('reader');
    expect(reasons).toEqual(['A unsupported', 'B unsupported']); // the "not saved in this browser" notice
    mem.writes = 0;
    expect(a.write(sample({ time: 140 }))).toBe(false);
    expect(b.write(sample({ time: 101 }))).toBe(false);
    expect(a.finish()).toBe(false);
    expect(b.clear(false)).toBe(false);
    expect(b.write(sample({ time: 102 }))).toBe(false);
    expect(mem.writes).toBe(0);
    expect(resumeOf(mem)?.time).toBe(100);
  });

  it('every lock failure turns read-only with the notice; acquire() never rejects', async () => {
    for (const [what, locks] of [
      ['sync throw', { request: () => { throw new Error('SecurityError'); } }],
      ['async rejection', { request: () => Promise.reject(new Error('AbortError')) }],
      ['a late rejection that never calls back', { request: (_n: string, _o: unknown, cb: (l: unknown) => unknown) => Promise.resolve().then(() => { throw new Error('x'); }).finally(() => void cb) }],
    ] as [string, LockManagerLike][]) {
      const mem = new MemStorage();
      mem.map.set(saveKey(KEY), serializeSave(sample({ time: 50 })));
      const s = new RunStore(mem, KEY, false, locks);
      let notices = 0;
      s.onReader = (r) => {
        expect(r).toBe('unsupported');
        notices++;
      };
      expect(s.load()?.time).toBe(50);
      await expect(s.acquire()).resolves.toBe('reader');
      expect(notices, what).toBe(1);
      expect(s.readerReason).toBe('unsupported');
      expect(s.write(sample({ time: 60 }))).toBe(false);
      expect(s.clear(false)).toBe(false);
      expect(s.finish()).toBe(false);
      expect(resumeOf(mem)?.time).toBe(50);
    }
    // a lock held elsewhere: read-only for the other reason
    const locks = new FakeLocks();
    const mem = new MemStorage();
    await page(mem, locks);
    const r = new RunStore(mem, KEY, false, locks);
    let reason = '';
    r.onReader = (x) => void (reason = x);
    expect(await r.acquire()).toBe('reader');
    expect(reason).toBe('other-tab');
  });

  it('grant-then-reject: a writer whose lock is revoked is demoted at once and never writes again (regression)', async () => {
    // a lock manager whose grants can be revoked (the request promise rejects with AbortError, as `steal` does)
    const holders = new Map<string, () => void>();
    const revocable: LockManagerLike = {
      request: (name, _o, cb) => {
        if (holders.has(name)) return Promise.resolve(cb(null));
        return new Promise((resolve, reject) => {
          holders.set(name, () => {
            holders.delete(name);
            const e = new Error('revoked');
            e.name = 'AbortError';
            reject(e);
          });
          Promise.resolve(cb({ name })).then(() => {
            holders.delete(name);
            resolve(undefined);
          });
        });
      },
    };
    const mem = new MemStorage();
    const a = new RunStore(mem, KEY, false, revocable);
    const notices: string[] = [];
    a.onReader = (r) => void notices.push(r);
    a.load();
    expect(await a.acquire()).toBe('writer');
    expect(a.write(fresh0({ time: 100 }))).toBe(true);
    holders.get(a.name)!(); // revoke A's lock
    await flush();
    expect(a.role).toBe('reader');
    expect(a.active).toBe(false);
    expect(notices).toEqual(['unsupported']); // notified once
    // B gets the lock, plays on and wins
    const b = new RunStore(mem, KEY, false, revocable);
    expect(b.load()?.time).toBe(100);
    expect(await b.acquire()).toBe('writer');
    expect(b.write(fresh0({ time: 140 }))).toBe(true);
    expect(b.finish()).toBe(true);
    expect(resumeOf(mem)).toBeNull();
    // A keeps playing: nothing it does recreates the save
    mem.writes = 0;
    expect(a.write(fresh0({ time: 102 }))).toBe(false);
    expect(a.clear(false)).toBe(false);
    expect(a.finish()).toBe(false);
    expect(mem.writes).toBe(0);
    expect(resumeOf(mem)).toBeNull();
    expect(notices).toEqual(['unsupported']);
  });

  it('practice starts never read or write the save', async () => {
    expect(isPractice(new URLSearchParams('at=arena2'))).toBe(true);
    expect(isPractice(new URLSearchParams('at=nonsense'))).toBe(true);
    expect(isPractice(new URLSearchParams('level=ascent'))).toBe(false);
    const mem = new MemStorage();
    mem.map.set(saveKey(KEY), serializeSave(sample()));
    const locks = new FakeLocks();
    const store = new RunStore(mem, KEY, true, locks);
    mem.reads = 0;
    mem.writes = 0;
    expect(store.load()).toBeNull();
    expect(await store.acquire()).toBe('practice');
    expect(locks.held.size).toBe(0); // a practice page never takes the writer lock either
    expect(store.write(sample())).toBe(false);
    store.clear();
    expect(store.finish()).toBe(false);
    expect(mem.reads).toBe(0);
    expect(mem.writes).toBe(0);
    expect(mem.map.size).toBe(1);
  });

  it('an unload flush right after an event save still lands a changed snapshot; identical snapshots are deduped', async () => {
    const mem = new MemStorage();
    const { store } = await page(mem, new FakeLocks());
    expect(store.write(sample())).toBe(true); // the event save (a shrine, say)
    const newer = sample({ time: 735.4, kills: 42, counted: [101, 102, 140, 201, 202], spent: [3, 9, 11] });
    expect(store.write(newer)).toBe(true); // the pagehide flush a moment later
    expect(resumeOf(mem)).toMatchObject({ time: 735.4, kills: 42, spent: [3, 9, 11] });
    mem.writes = 0;
    expect(store.write(newer)).toBe(false); // visibility-hidden then pagehide: nothing changed, nothing rewritten
    expect(mem.writes).toBe(0);
    expect(store.write({ ...newer, time: 735.5 })).toBe(true);
  });

  it('private mode / quota failures never crash: the run just goes unsaved', async () => {
    const s = new RunStore(brokenStorage, KEY, false, new FakeLocks());
    expect(s.load()).toBeNull();
    expect(await s.acquire()).toBe('reader'); // nothing proves that writing is safe
    expect(s.write(sample())).toBe(false);
    expect(() => s.clear(false)).not.toThrow();
    expect(() => s.finish()).not.toThrow();
    const none = new RunStore(null, KEY, false);
    expect(none.load()).toBeNull();
    expect(none.write(sample())).toBe(false);
  });

  it('a victory (RunTracker) in the writer clears the save', async () => {
    const mem = new MemStorage();
    const { store } = await page(mem, new FakeLocks());
    const bus = new EventBus<GameEvents>();
    const run = new RunTracker(bus, () => 1, () => '', () => 0, 2, { resumeOnDeath: true });
    bus.on('runEnd', (e) => e.result.completed && store.finish());
    run.start();
    run.restore({ time: 100, kills: 5, deaths: 1, bosses: 3, counted: [] });
    store.write(sample());
    bus.emit('bossDefeated', { enemyId: 9, fortId: 4, boss: 'shogun' });
    run.step(1 / 60);
    expect(run.view().state).toBe('won');
    expect(resumeOf(mem)).toBeNull();
    expect(store.write({ ...sample(), time: 999 })).toBe(false); // the pagehide after the victory
    expect(resumeOf(mem)).toBeNull();
  });

  it('a bfcache-restored document reloads: no write, no lock use from the old document', async () => {
    const mem = new MemStorage();
    const locks = new FakeLocks();
    let requests = 0;
    const counting: LockManagerLike = { request: (n, o, cb) => (requests++, locks.request(n, o, cb)) };
    const store = new RunStore(mem, KEY, false, counting);
    store.load();
    expect(await store.acquire()).toBe('writer');
    const handlers: Record<string, (e: { persisted?: boolean }) => void> = {};
    let reloads = 0;
    let flushes = 0;
    bindPageLifecycle({ addEventListener: (t, fn) => void (handlers[t] = fn) }, store, () => (flushes++, store.write(fresh0({ time: 20 }))), () => reloads++);
    handlers.pagehide({ persisted: true }); // into the bfcache: the final flush, then the lock goes
    expect(flushes).toBe(1);
    expect(resumeOf(mem)?.time).toBe(20);
    await flush();
    expect(locks.held.size).toBe(0);
    expect(store.role).toBe('gone');
    // another tab takes over and saves further
    const next = await page(mem, locks);
    expect(next.role).toBe('writer');
    next.store.write(fresh0({ time: 450 }));
    // the old document comes back from the bfcache: it reloads before anything else
    mem.writes = 0;
    handlers.pageshow({ persisted: true });
    expect(reloads).toBe(1);
    expect(store.write(fresh0({ time: 13 }))).toBe(false); // (even if it tried)
    expect(store.clear(false)).toBe(false);
    expect(store.finish()).toBe(false);
    expect(await store.acquire()).toBe('gone');
    expect(requests).toBe(1); // never asked for the lock again
    expect(mem.writes).toBe(0);
    expect(resumeOf(mem)?.time).toBe(450);
    handlers.pageshow({ persisted: false }); // a normal first show: nothing
    expect(reloads).toBe(1);
  });

  it('a lock granted after pagehide is handed straight back and never takes ownership', async () => {
    const mem = new MemStorage();
    let grant: ((lock: unknown) => Promise<void> | void) | null = null;
    let returned: unknown = 'unset';
    const slow: LockManagerLike = {
      request: (_n, _o, cb) => {
        grant = cb;
        return new Promise(() => {});
      },
    };
    const store = new RunStore(mem, KEY, false, slow);
    store.load();
    store.clear(false); // even a pending ?newrun
    const role = store.acquire();
    store.release(); // pagehide before the grant
    returned = grant!({ name: 'late' }); // the late grant
    expect(returned).toBeUndefined(); // released at once (no held promise)
    expect(await role).toBe('gone');
    expect(store.active).toBe(false);
    mem.map.set(saveKey(KEY), serializeSave(sample({ time: 300 })));
    expect(store.write(fresh0())).toBe(false);
    expect(resumeOf(mem)?.time).toBe(300); // the pending ?newrun never wiped it
  });

  it('there is no migration: keys other than this level + seed are never read, written or deleted', async () => {
    const mem = new MemStorage();
    const base = saveKey(KEY);
    const others: [string, string][] = [
      [`${base}.tab-A`, JSON.stringify({ ...sample({ time: 900 }), floor: 0 })], // a round-4 per-session leftover
      [`${base}.clear`, JSON.stringify({ cleared: true, rev: 1, session: 'x', at: 5 })],
      ['river-ninja.run.ascent.1.234e+21', serializeSave({ ...sample(), seed: 1 })], // another seed, odd-looking key
      ['river-ninja.run.ascent.33', serializeSave({ ...sample(), seed: 33 })],
    ];
    for (const [k, v] of others) mem.map.set(k, v);
    const { store, saved } = await page(mem, new FakeLocks());
    expect(saved).toBeNull(); // the leftovers are not this level + seed's save
    store.write(fresh0());
    store.clear(false);
    store.write(fresh0({ time: 2 }));
    store.finish();
    for (const [k, v] of others) expect(mem.map.get(k)).toBe(v);
  });

  it('gates whose keepers he has reached round-trip; a broken list never costs the run', () => {
    expect(parseSave(serializeSave(sample({ reached: [7, 99] })), KEY)?.reached).toEqual([7, 99]);
    expect(parseSave(serializeSave(sample()), KEY)?.reached).toBeUndefined();
    expect(parseSave(JSON.stringify({ ...sample(), reached: 'x' }), KEY)).toMatchObject({ time: sample().time });
  });

  it('opened barred gates round-trip; an older save without the field (or with a broken one) still loads', () => {
    expect(parseSave(serializeSave(sample({ opened: [7, 12] })), KEY)?.opened).toEqual([7, 12]);
    const old = parseSave(serializeSave(sample()), KEY);
    expect(old?.time).toBe(734.5);
    expect(old && 'opened' in old).toBe(false);
    const broken = parseSave(JSON.stringify({ ...sample(), opened: 'x' }), KEY);
    expect(broken?.time).toBe(734.5);
    expect(broken?.opened).toBeUndefined();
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

  describe('what a loaded save has really won', () => {
    const forts = [1, 2, 3, 4].map((id) => ({ id, bossSpawnId: 900 + id }));
    const names = ['banditKing', 'dragonEmpress', 'hollowRonin', 'shogun'];
    const level = { forts, spawns: { enemies: names.map((boss, i) => ({ id: 901 + i, kind: 'shogun', boss })) } } as unknown as Level;
    /** Loaded from storage as the game does it, and the abilities the player then has. */
    const load = (beaten: unknown[], abilities: unknown = [], lv = level) => {
      const save = provenWins(parseSave(JSON.stringify({ ...sample(), beaten, abilities }), KEY)!, lv);
      const powers = new BossPowers(new EventBus<GameEvents>(), () => []);
      powers.resume(save, {} as PowerPlayer);
      return { beaten: save.beaten, bosses: save.bosses, abilities: powers.abilities() };
    };

    it('an old save with only the fort’s id, or a boss name nobody knows: the win, the count and the ability are his', () => {
      const all = ['berserk', 'fire', 'phase'];
      for (let n = 1; n <= 3; n++)
        expect(load(forts.slice(0, n).map((f) => ({ fortId: f.id })))).toEqual({ beaten: names.slice(0, n).map((boss, i) => ({ fortId: i + 1, boss })), bosses: n, abilities: all.slice(0, n) });
      expect(load([{ fortId: 1, boss: 'bandit king' }])).toEqual({ beaten: [{ fortId: 1, boss: 'banditKing' }], bosses: 1, abilities: ['berserk'] });
    });

    it('a name that disagrees with its fort loses to the fort', () => {
      expect(load([{ fortId: 1, boss: 'hollowRonin' }], ['phase'])).toEqual({ beaten: [{ fortId: 1, boss: 'banditKing' }], bosses: 1, abilities: ['berserk'] });
    });

    it('a stored ability without its boss beaten gives nothing; a damaged list loses nothing', () => {
      expect(load([], ['phase'])).toEqual({ beaten: [], bosses: 0, abilities: [] });
      expect(load([{ fortId: 1, boss: 'banditKing' }], 'x')).toEqual({ beaten: [{ fortId: 1, boss: 'banditKing' }], bosses: 1, abilities: ['berserk'] });
    });

    it('a closed arena, an unknown fort and a fort listed twice win nothing', () => {
      const closed = { ...level, forts: [forts[0], { id: 2, bossSpawnId: -1 }], spawns: { enemies: level.spawns.enemies.slice(0, 1) } } as unknown as Level;
      expect(load([{ fortId: 2 }, { fortId: 2, boss: 'dragonEmpress' }, { fortId: 77, boss: 'hollowRonin' }], ['fire'], closed)).toEqual({ beaten: [], bosses: 0, abilities: [] });
      expect(load([{ fortId: 1 }, { fortId: 1 }]).beaten).toHaveLength(1);
    });
  });

  it('crossed crossings survive a reload; a save without them, or with a damaged list, loads with none', () => {
    expect(parseSave(serializeSave(sample({ crossed: [7] })), KEY)?.crossed).toEqual([7]);
    expect(parseSave(serializeSave(sample()), KEY)?.crossed).toBeUndefined();
    expect(parseSave(JSON.stringify({ ...sample(), crossed: 'x' }), KEY)).toMatchObject({ time: sample().time });
  });

  it('won battles, drunk wells and the hearts from kills survive a reload; absent or damaged = none, and the rest loads', () => {
    const three = (o: object) => { const s = parseSave(JSON.stringify({ ...sample(), ...o }), KEY)!; return [s.battles, s.wells, s.hearts, s.time]; };
    const { time } = sample();
    expect(three({ battles: [78, 90], wells: [90], hearts: 6 })).toEqual([[78, 90], [90], 6, time]);
    expect(three({})).toEqual([undefined, undefined, undefined, time]);
    for (const bad of ['x', [1, 'x'], {}, null]) expect(three({ battles: bad, wells: bad, hearts: bad })).toEqual([undefined, undefined, undefined, time]);
    for (const hearts of [0, -1, 5.5]) expect(three({ hearts })[2]).toBeUndefined();
    for (const key of ['battles', 'wells', 'hearts']) expect(parseSave(serializeSave(sample()), KEY)).not.toHaveProperty(key);
    expect([...wonBattles({ wells: [90] })], 'a drunk one was won').toEqual([90]);
  });

  it('a save without `rung`, or with a damaged one, still loads', () => {
    const { rung: _gone, ...without } = sample();
    expect(parseSave(JSON.stringify(without), KEY)).toMatchObject({ rung: [], time: sample().time });
    expect(parseSave(JSON.stringify({ ...sample(), rung: 'x' }), KEY)?.rung).toEqual([]);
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

  it('a battle is won with its whole group or not at all, also inside a fort, whose fall changes nothing about it', () => {
    const make = (): Level => {
      const l = fortLevel();
      l.spawns.enemies.push(spawn(701, 70, { fortId: 1 }), spawn(702, 70, { fortId: 1 }));
      l.battles = [{ groupId: 70, gap: 0.4, ground: [box3(-9, 0, -9, 9, 5, 9)] }]; // (without a ground its dead are anybody's)
      return l;
    };
    const level = make(), groups = fortGroups(level), killed = [101, 501, 701];
    expect([...groups[0].ids], 'they are not the King’s').toEqual([500, 501, 502]);
    for (const beaten of [new Set<number>(), new Set([1])]) for (const won of [new Set<number>(), new Set([70, 99])]) {
      const held = heldBattles(level, won), kings = beaten.size > 0, theirs = won.size > 0;
      expect(persistableKilled(killed, groups, beaten, held)).toEqual([101, ...(kings ? [501] : []), ...(theirs ? [701] : [])]);
      const left = [102, ...(kings ? [] : [500, 501, 502]), 600, 601, ...(theirs ? [] : [701, 702])];
      expect(standing(level.spawns.enemies, groups, beaten, killed, held).map((e) => e.id)).toEqual(left);
      const loaded = make();
      applySaveToLevel(loaded, { beaten: [...beaten].map((fortId) => ({ fortId })), killed, spent: [], battles: [...won] });
      expect(loaded.spawns.enemies.map((e) => e.id), 'a load says the same').toEqual(left);
    }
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

describe('run save: level shape', () => {
  const terrain = (originZ: number, rows: number) => ({ terrain: { originX: -150, originZ, cellSize: 2, cols: 151, rows, heights: [] } }) as unknown as Level;
  const today = terrain(-460, 676);
  const stretched = terrain(-460, 726); // the +100 m stretch inserts ground rows
  const pose = { x: 3, y: 40, z: 700, yaw: 1 };

  it('a pose saved on the same shape is trusted; on another shape (or with no shape) it falls back to the shrine', () => {
    expect(levelShape(today)).not.toBe(levelShape(stretched));
    expect(levelShape(today)).toBe(levelShape(terrain(-460, 676)));
    expect(resumePoseOf({ pose, shape: levelShape(today) }, today)).toEqual(pose);
    expect(resumePoseOf({ pose, shape: levelShape(today) }, stretched)).toBeNull(); // the stretch moved z > 632 by up to 100 m
    expect(resumePoseOf({ pose }, today)).toBeNull(); // a save from before shapes were recorded
    expect(resumePoseOf({ pose: null, shape: levelShape(today) }, today)).toBeNull();
  });

  it('the shape round-trips through parse, and a save without one still loads (ids are stable across reshapes)', () => {
    const base = JSON.parse(serializeSave(parseSave(JSON.stringify({ v: 1, level: 'journey', seed: 1, shrine: 3, shrines: [3], pose, time: 5, kills: 2, deaths: 0, bosses: 0, beaten: [], rung: [], abilities: [], killed: [7], counted: [7], spent: [], savedAt: 0 }), { level: 'journey', seed: 1 })!)) as RunSave;
    expect(base.shape).toBeUndefined();
    expect(base.killed).toEqual([7]);
    const withShape = parseSave(serializeSave({ ...base, shape: levelShape(today) }), { level: 'journey', seed: 1 })!;
    expect(withShape.shape).toBe(levelShape(today));
    expect(parseSave(JSON.stringify({ ...base, shape: 42 }), { level: 'journey', seed: 1 })!.shape).toBeUndefined();
  });
});

describe('run save: the hearts from kills', () => {
  const save = (o: object) => parseSave(JSON.stringify({ v: 1, level: 'journey', seed: 1, shrine: null, shrines: [], pose: null, time: 5, kills: 2, deaths: 0, bosses: 0, beaten: [], rung: [], abilities: [], killed: [], counted: [7], spent: [], savedAt: 0, ...o }), { level: 'journey', seed: 1 })!;
  it('survive a reload; missing or damaged = not said, and the run still loads', () => {
    expect(parseSave(serializeSave(save({ hearts: 6 })), { level: 'journey', seed: 1 })!.hearts).toBe(6);
    expect(save({})).not.toHaveProperty('hearts');
    for (const hearts of [0, -1, 5.5, 'x', [6], null]) expect([save({ hearts }).hearts, save({ hearts }).counted]).toEqual([undefined, [7]]);
  });

  it('assassinations and boss splits round-trip through parseSave/serializeSave and stay absent on old saves (Captain bec96b63)', () => {
    expect(save({})).not.toHaveProperty('assassinations');
    expect(save({})).not.toHaveProperty('splits');
    const splits = [{ boss: 'banditKing' as const, at: 42.5, fight: 12.2 }, { boss: 'dragonEmpress' as const, at: 95 }];
    const rt = parseSave(serializeSave(save({ assassinations: 4, splits })), { level: 'journey', seed: 1 })!;
    expect(rt.assassinations).toBe(4);
    expect(rt.splits).toEqual(splits);
    // Damaged fields are dropped without losing the run
    const bad = save({ assassinations: -1, splits: [{ boss: 'unknown', at: 10 }, { boss: 'shogun', at: 120, fight: -5 }] });
    expect(bad.assassinations).toBeUndefined();
    expect(bad.splits).toEqual([{ boss: 'shogun', at: 120 }]);
  });
});
