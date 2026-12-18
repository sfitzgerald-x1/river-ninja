// The run save (user: "Reloading the site should start you back at the last checkpoint with the latest timer"). Owned by
// the captain. Pure: no DOM, no three; the game passes `localStorage` (or nothing) as the storage.
//
// One save per level and seed (`river-ninja.run.<level>.<seed>`), written by ONE tab at a time (RunStore: the Web Locks
// API picks the writer; other tabs play but never save). It holds everything a resume needs: the last village
// shrine reached (and its validated resume pose), the run clock, kills (+ the spawn ids already counted), deaths, the
// bosses beaten, the bells rung and abilities granted, the spawn ids that stay dead and the spent pickups.
//   - practice starts (?at=…) never read or write it (RunStore with practice = true is inert);
//   - a victory clears it, and so does "New run" (?newrun or the pause-screen button);
//   - escorts of a boss that is NOT beaten are never persisted as dead (Mechanics Lead amendment): the whole group comes
//     back fresh on every resume until the boss falls, then the whole group stays dead for good.
import type { AbilityId, BossId, Level } from '../core/contract';
import { ABILITY_ORDER, BOSS_ORDER } from '../core/contract';

export const SAVE_VERSION = 1;
export const SAVE_PREFIX = 'river-ninja.run';

export interface BeatenFort {
  fortId: number;
  boss?: BossId;
}

export interface SavedPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface RunSave {
  v: typeof SAVE_VERSION;
  level: string;
  seed: number;
  /** Checkpoint.id of the last shrine reached (the resume point), or null: resume at the run's spawn. */
  shrine: number | null;
  /** Every shrine reached so far (each is reached and announced once). */
  shrines: number[];
  /** The validated resume pose at the time of the save (re-validated on load; the shrine's own position is the fallback). */
  pose: SavedPose | null;
  /** Run clock (simulation seconds). */
  time: number;
  kills: number;
  deaths: number;
  /** Bosses beaten in BOSS_ORDER (RunTracker's count). */
  bosses: number;
  beaten: BeatenFort[];
  /** Fort ids whose shrine bell has been rung. */
  rung: number[];
  abilities: AbilityId[];
  /** Spawn ids that stay dead (ordinary enemies; never the escort of an unbeaten boss). */
  killed: number[];
  /** Spawn ids already counted as kills (each counts at most once, so a respawned escort adds nothing). */
  counted: number[];
  /** Spent pickup ids. */
  spent: number[];
  savedAt: number;
  /** Monotonic revision of the stored record (stamped by RunStore: each write is the stored rev + 1). */
  rev?: number;
}

/** Run progress order: more bosses, then more shrines, then more time. >0 when `a` is further along than `b`. */
export function compareProgress(a: Pick<RunSave, 'bosses' | 'shrines' | 'time'>, b: Pick<RunSave, 'bosses' | 'shrines' | 'time'>): number {
  return a.bosses - b.bosses || a.shrines.length - b.shrines.length || a.time - b.time;
}

/** Which level (and seed) a page loads, mirroring chooseLevel: the save key. */
export function levelKey(q: URLSearchParams): { level: string; seed: number } {
  if (q.has('test')) return { level: 'test', seed: 0 };
  if (q.get('level') !== 'ascent') return { level: 'valley', seed: 0 };
  const seed = Math.floor(Number(q.get('seed') ?? 1));
  return { level: 'ascent', seed: Number.isFinite(seed) && seed > 0 ? seed : 1 };
}

export const saveKey = (k: { level: string; seed: number }): string => `${SAVE_PREFIX}.${k.level}.${k.seed}`;

/** A practice start never touches the save: any `?at=` (valid or not) or `?skip=` marks the page as practice. */
export const isPractice = (q: URLSearchParams): boolean => q.has('at') || q.has('skip');

export interface SaveStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly length: number;
  key(index: number): string | null;
}

const nums = (v: unknown): number[] | null => (Array.isArray(v) && v.every((n) => typeof n === 'number' && Number.isFinite(n)) ? (v as number[]) : null);
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Parse and validate a stored save; null when absent, corrupt, from another version, or for another level / seed. */
export function parseSave(raw: string | null, key: { level: string; seed: number }): RunSave | null {
  if (!raw) return null;
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!o || typeof o !== 'object' || o.v !== SAVE_VERSION || o.level !== key.level || o.seed !== key.seed) return null;
  if (!fin(o.time) || !fin(o.kills) || !fin(o.deaths) || !fin(o.bosses)) return null;
  const shrines = nums(o.shrines);
  const rung = nums(o.rung);
  const killed = nums(o.killed);
  const counted = nums(o.counted);
  const spent = nums(o.spent);
  if (!shrines || !rung || !killed || !counted || !spent) return null;
  if (o.shrine !== null && !fin(o.shrine)) return null;
  if (!Array.isArray(o.beaten) || !o.beaten.every((b) => b && typeof b === 'object' && fin((b as BeatenFort).fortId))) return null;
  if (!Array.isArray(o.abilities)) return null;
  const abilities = (o.abilities as unknown[]).filter((a): a is AbilityId => (ABILITY_ORDER as readonly unknown[]).includes(a));
  // consistency: the boss count is what the beaten forts prove (RunTracker's rule: the leading bosses of BOSS_ORDER, in
  // order), whatever the stored number says; only beaten forts can have a rung bell
  const beaten = (o.beaten as BeatenFort[]).map((b) => (b.boss ? { fortId: b.fortId, boss: b.boss } : { fortId: b.fortId }));
  const beatenBosses = new Set(beaten.map((b) => b.boss).filter(Boolean));
  let bosses = 0;
  while (bosses < BOSS_ORDER.length && beatenBosses.has(BOSS_ORDER[bosses])) bosses++;
  const beatenForts = new Set(beaten.map((b) => b.fortId));
  const p = o.pose as SavedPose | null;
  const pose = p && typeof p === 'object' && fin(p.x) && fin(p.y) && fin(p.z) && fin(p.yaw) ? { x: p.x, y: p.y, z: p.z, yaw: p.yaw } : null;
  return {
    v: SAVE_VERSION,
    level: key.level,
    seed: key.seed,
    shrine: o.shrine as number | null,
    shrines,
    pose,
    time: Math.max(0, o.time),
    kills: Math.max(0, o.kills), // a score total (streak weights may make it fractional)
    deaths: Math.max(0, Math.floor(o.deaths)),
    bosses,
    beaten,
    rung: rung.filter((id) => beatenForts.has(id)),
    abilities,
    killed,
    counted,
    spent,
    savedAt: fin(o.savedAt) ? o.savedAt : 0,
    rev: fin(o.rev) ? o.rev : 0,
  };
}

export const serializeSave = (s: RunSave): string => JSON.stringify(s);

/** The part of the Web Locks API the store uses (`navigator.locks`). */
export interface LockManagerLike {
  request(name: string, options: { ifAvailable: true }, callback: (lock: unknown) => Promise<void> | void): Promise<unknown>;
}

/** Keys earlier builds wrote for this level + seed: per-session keys `<saveKey>.<session>` (round 4). */
function isSessionKey(base: string, k: string): boolean {
  return k.startsWith(base + '.') && !k.slice(base.length + 1).includes('.');
}

/**
 * Migration from earlier builds: the furthest live run among the single key and any per-session keys. A run is live
 * unless a clear newer than what its writer knew exists (their own `floor` / tombstone `at` fields; used here only).
 */
export function pickMigrated(values: readonly (string | null)[], key: { level: string; seed: number }): RunSave | null {
  let floor = 0;
  const saves: { save: RunSave; floor: number }[] = [];
  for (const raw of values) {
    if (!raw) continue;
    let o: { cleared?: unknown; at?: unknown; floor?: unknown };
    try {
      o = JSON.parse(raw) as typeof o;
    } catch {
      continue;
    }
    if (o && o.cleared === true) {
      floor = Math.max(floor, fin(o.at) ? o.at : 0);
      continue;
    }
    const save = parseSave(raw, key);
    if (!save) continue;
    const f = fin(o.floor) ? o.floor : 0;
    floor = Math.max(floor, f);
    saves.push({ save, floor: f });
  }
  let best: RunSave | null = null;
  for (const c of saves) if (c.floor >= floor && (!best || compareProgress(c.save, best) > 0)) best = c.save;
  return best;
}

export type StoreRole = 'practice' | 'pending' | 'writer' | 'reader' | 'single';

/**
 * The run save for one level + seed, with ONE writer at a time (no cross-tab merging: localStorage has no
 * compare-and-set).
 *
 * - Every page READS the save at boot (load; synchronous, so the level can be built from it).
 * - acquire(): `navigator.locks.request(<saveKey>, { ifAvailable: true })`, held for the page's lifetime (release() on
 *   pagehide). The holder is THE writer: it saves, clears (victory, New run, ?newrun) and migrates old keys. A tab that
 *   does not get the lock plays but never writes (`reader`). Closing the writer frees the lock; the next tab opened
 *   becomes the writer and loads the latest save.
 * - If the save changed between this page's boot read and getting the lock (the previous writer's last flush), the
 *   store does not write over it: `onConflict` fires (the game reloads before the run starts) and the role is `reader`.
 * - No navigator.locks: `single`, a best-effort single writer (load, save, clear; no cross-tab guarantee).
 * - Practice: inert. Writes are deduped (an identical snapshot is not rewritten), never throttled by time; storage
 *   failures (private mode, quota) never throw. Ordering uses the record's monotonic `rev`, never the wall clock.
 */
export class RunStore {
  role: StoreRole;
  private lastBody: string | null = null;
  private closed = false;
  /** What load() picked at boot (serialized), to detect a write between the boot read and the lock. */
  private bootPick: string | null = null;
  private loaded = false;
  /** ?newrun / New run asked for before the lock was granted: done when it is. */
  private newRunPending = false;
  private releaseLock: (() => void) | null = null;
  /** The lock was not available: another tab is the writer. */
  onReader: (() => void) | null = null;
  /** The save changed between this page's boot read and getting the lock. */
  onConflict: (() => void) | null = null;

  constructor(
    private readonly storage: SaveStorage | null,
    readonly key: { level: string; seed: number },
    readonly practice: boolean,
    private readonly locks: LockManagerLike | null = null,
  ) {
    this.role = practice || !storage ? 'practice' : locks ? 'pending' : 'single';
  }

  get name(): string {
    return saveKey(this.key);
  }

  /** May this tab write right now? */
  get active(): boolean {
    return (this.role === 'writer' || this.role === 'single') && !this.closed;
  }

  private get(k: string): string | null {
    try {
      return this.storage!.getItem(k);
    } catch {
      return null; // storage blocked
    }
  }

  private set(k: string, v: string): boolean {
    try {
      this.storage!.setItem(k, v);
      return true;
    } catch {
      return false; // quota / blocked: the run goes on unsaved
    }
  }

  private remove(k: string): void {
    try {
      this.storage!.removeItem(k);
    } catch {
      /* blocked */
    }
  }

  private sessionKeys(): string[] {
    const out: string[] = [];
    try {
      for (let i = 0; i < this.storage!.length; i++) {
        const k = this.storage!.key(i);
        if (k && isSessionKey(this.name, k)) out.push(k);
      }
    } catch {
      /* blocked */
    }
    return out;
  }

  /** The run to resume now: the single key, or (old builds) the furthest live run among it and per-session keys. */
  private pick(): RunSave | null {
    const extra = this.sessionKeys();
    const main = this.get(this.name);
    if (!extra.length) return parseSave(main, this.key);
    return pickMigrated([main, ...extra.map((k) => this.get(k))], this.key);
  }

  /** Read the save (any role but practice). Call once at boot, before building the level. */
  load(): RunSave | null {
    if (this.role === 'practice') return null;
    const s = this.pick();
    this.loaded = true;
    this.bootPick = s ? serializeSave(s) : null;
    return s;
  }

  /** Ask for the writer lock (once, at boot; again after a bfcache restore). Resolves with the role. */
  acquire(): Promise<StoreRole> {
    if (this.role === 'practice' || this.role === 'single' || !this.locks) {
      if (this.role === 'single') this.becomeWriter();
      return Promise.resolve(this.role);
    }
    this.role = 'pending';
    return new Promise<StoreRole>((resolve) => {
      this.locks!.request(this.name, { ifAvailable: true }, (lock) => {
        if (!lock) {
          this.role = 'reader';
          this.onReader?.();
          resolve(this.role);
          return;
        }
        this.role = 'writer';
        this.becomeWriter();
        resolve(this.role);
        if (this.role !== 'writer') return; // a conflict: hand the lock straight back (for the reloaded page)
        // hold the lock until release() (pagehide) or the page goes away
        return new Promise<void>((done) => (this.releaseLock = done));
      }).catch(() => {
        this.role = 'reader'; // the lock manager failed: never write without the guarantee
        resolve(this.role);
      });
    });
  }

  private becomeWriter(): void {
    if (this.newRunPending) {
      this.newRunPending = false;
      this.wipe();
      return;
    }
    if (this.loaded && this.role === 'writer') {
      const now = this.pick();
      if ((now ? serializeSave(now) : null) !== this.bootPick) {
        // the previous writer flushed after this page read the save: never overwrite it with an older run
        this.role = 'reader';
        this.onConflict?.();
        return;
      }
    }
    // migration: an old build's per-session keys become the single key, then go (bounded keys)
    const extra = this.sessionKeys();
    if (extra.length) {
      const best = this.pick();
      if (best) this.set(this.name, serializeSave({ ...best, rev: (best.rev ?? 0) + 1 }));
      else this.remove(this.name);
      for (const k of extra) this.remove(k);
    } else {
      const raw = this.get(this.name);
      if (raw && !parseSave(raw, this.key)) this.remove(this.name); // an old tombstone / corrupt record
    }
  }

  /** Let go of the writer lock (pagehide, after the final flush). */
  release(): void {
    this.releaseLock?.();
    this.releaseLock = null;
    if (this.role === 'writer') this.role = 'pending';
  }

  /** Write `s` as the writer. Returns whether it was written (false: not the writer, closed, unchanged, or refused). */
  write(s: RunSave): boolean {
    if (!this.active) return false;
    const body = serializeSave({ ...s, savedAt: 0, rev: 0 });
    if (body === this.lastBody) return false;
    const stored = parseSave(this.get(this.name), this.key);
    const raw = serializeSave({ ...s, savedAt: Date.now(), rev: (stored?.rev ?? 0) + 1 });
    if (!this.set(this.name, raw)) return false;
    this.lastBody = body;
    this.bootPick = serializeSave(parseSave(raw, this.key)!); // what a re-acquire (bfcache restore) must find unchanged
    return true;
  }

  private wipe(): void {
    this.remove(this.name);
    for (const k of this.sessionKeys()) this.remove(k);
    this.lastBody = null;
    this.bootPick = null;
  }

  /** New run / ?newrun: an unconditional fresh start in the writer (asked before the lock: done once it is granted; a
   *  reader cannot clear). `close` (default) also stops writing (New run right before the reload, whose pagehide must not
   *  write the old run back); ?newrun keeps saving the new run. Returns whether the save was (or will be) cleared. */
  clear(close = true): boolean {
    if (this.role === 'practice') return false;
    let cleared = false;
    if (this.active) {
      this.wipe();
      cleared = true;
    } else if (this.role === 'pending') {
      this.newRunPending = true;
      cleared = true;
    }
    if (close) this.closed = true;
    return cleared;
  }

  /** Victory: the writer clears the save; any other tab writes nothing. Always stops writing. */
  finish(): boolean {
    const cleared = this.active;
    if (cleared) this.wipe();
    this.closed = true;
    return cleared;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Fort groups: the boss and everyone tied to it (guards, phantoms, seated henchmen) by EnemySpawn.fortId or the boss's
// groupId. Runtime reinforcements carry the boss's groupId too (the game matches them by that).

export interface FortGroup {
  fortId: number;
  bossSpawnId: number;
  /** The boss spawn's groupId (null when the level has no spawn for the boss, e.g. a practice start skipped it). */
  groupId: number | null;
  ids: Set<number>;
}

export function fortGroups(level: Pick<Level, 'forts' | 'spawns'>, spawns = level.spawns.enemies): FortGroup[] {
  return level.forts.map((f) => {
    const boss = spawns.find((s) => s.id === f.bossSpawnId);
    const gid = boss ? boss.groupId : null;
    const ids = new Set(spawns.filter((s) => s.id === f.bossSpawnId || s.fortId === f.id || (gid !== null && s.groupId === gid)).map((s) => s.id));
    return { fortId: f.id, bossSpawnId: f.bossSpawnId, groupId: gid, ids };
  });
}

/** The killed spawn ids worth persisting: never a member of an unbeaten fort's group (they come back fresh). */
export function persistableKilled(killed: Iterable<number>, groups: readonly FortGroup[], beatenFortIds: ReadonlySet<number>): number[] {
  const pending = new Set<number>();
  for (const g of groups) if (!beatenFortIds.has(g.fortId)) for (const id of g.ids) pending.add(id);
  const out: number[] = [];
  for (const id of killed) if (!pending.has(id)) out.push(id);
  return out.sort((a, b) => a - b);
}

/**
 * Apply a save to the level BEFORE the player, enemies, GateController and renderers exist (like applyDebugStart): drop
 * the spawns that stay dead (killed ids, and the WHOLE group of every beaten fort), open beaten forts' exit seals, and
 * remove spent pickups. Returns the ids removed.
 */
export function applySaveToLevel(level: Level, save: Pick<RunSave, 'beaten' | 'killed' | 'spent'>): number[] {
  const beaten = new Set(save.beaten.map((b) => b.fortId));
  const dead = new Set(save.killed);
  for (const g of fortGroups(level)) if (beaten.has(g.fortId)) for (const id of g.ids) dead.add(id);
  for (const f of level.forts) if (beaten.has(f.id)) f.seal = undefined;
  const removed = level.spawns.enemies.filter((e) => dead.has(e.id)).map((e) => e.id);
  level.spawns.enemies = level.spawns.enemies.filter((e) => !dead.has(e.id));
  if (level.pickups && save.spent.length) {
    const spent = new Set(save.spent);
    level.pickups = level.pickups.filter((p) => !spent.has(p.id));
  }
  return removed;
}
