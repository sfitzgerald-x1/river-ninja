// The run save (user: "Reloading the site should start you back at the last checkpoint with the latest timer"). Owned by
// the captain. Pure: no DOM, no three; the game passes `localStorage` (or nothing) as the storage.
//
// One run per level and seed; every page session writes ONLY its own key `river-ninja.run.<level>.<seed>.<session>` (see
// RunStore: no two tabs ever write the same key, so there is no read-then-write race). It holds everything a resume needs: the last village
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
  /** Per-session monotonic revision (stamped by RunStore). */
  rev?: number;
  /** The page session that wrote it (stamped by RunStore). */
  session?: string;
  /** The run's lineage: created at a fresh start, inherited by every page that resumes it (stamped by RunStore). */
  runId?: string;
  /** The newest clear the writing session knew of (ms): a record whose floor is below the newest clear anywhere is dead
   *  (written by a tab that had not seen that clear). Stamped by RunStore. */
  floor?: number;
}

/** What a clear leaves behind in the clearing session's key: a tombstone. `at` (ms) becomes the floor every live run
 *  must have seen. */
export interface ClearedRecord {
  cleared: true;
  rev: number;
  session: string;
  at: number;
}

export type StoredRecord = { kind: 'none' } | { kind: 'save'; save: RunSave } | { kind: 'cleared'; rev: number; session: string; at: number };

/** Classify a stored value: a run save, a clear tombstone, or nothing usable (absent, corrupt, another level). */
export function readRecord(raw: string | null, key: { level: string; seed: number }): StoredRecord {
  if (!raw) return { kind: 'none' };
  try {
    const o = JSON.parse(raw) as Partial<ClearedRecord>;
    if (o && o.cleared === true && fin(o.rev)) return { kind: 'cleared', rev: o.rev, session: typeof o.session === 'string' ? o.session : '', at: fin(o.at) ? o.at : 0 };
  } catch {
    return { kind: 'none' };
  }
  const save = parseSave(raw, key);
  return save ? { kind: 'save', save } : { kind: 'none' };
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
    session: typeof o.session === 'string' ? o.session : '',
    runId: typeof o.runId === 'string' ? o.runId : 'legacy',
    floor: fin(o.floor) ? o.floor : 0,
  };
}

export const serializeSave = (s: RunSave): string => JSON.stringify(s);

const newId = (): string => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

/** One stored record with its key. */
interface Found {
  key: string;
  rec: StoredRecord;
}

/**
 * The run save for one level + seed, race-free across tabs. Inert for practice starts, after a close (victory / New run)
 * and once STALE.
 *
 * WRITES: each page session writes only its OWN key, `<saveKey>.<session>`: a save `{ …run, rev, session, runId, floor,
 * savedAt }` or a tombstone `{ cleared, rev, session, at }`. Two tabs never write the same key, so localStorage's lack of
 * compare-and-set cannot lose another tab's revision. Writes are deduped (an identical snapshot is not rewritten), never
 * throttled by time.
 *
 * LOAD: read every key of this level + seed (and the pre-session legacy key). The floor is the newest clear anywhere (a
 * tombstone's `at`, or a save's inherited `floor`); saves below it are dead (written by a tab that never saw that clear:
 * no resurrection). Of the live saves, the most advanced run wins (bosses, then shrines, then time): a stale tab's
 * older snapshot can never shadow the active run. Dead records and superseded tombstones of other sessions are
 * garbage-collected (deleting a dead record is harmless even if its tab rewrites it: the rewrite is dead too).
 *
 * STALE: the window `storage` event (observe) marks this tab stale when another session clears after this tab's floor,
 * or writes this run's lineage at least as far along as this tab: it stops writing.
 *
 * FINISH (victory) clears only a run this tab still owns: no other session has written this run's lineage since this tab
 * last read it, and no newer clear exists. Otherwise it writes no tombstone (only drops its own key). New run / ?newrun
 * (clear) is an unconditional fresh start.
 */
export class RunStore {
  private lastBody: string | null = null;
  private closed = false;
  private stale = false;
  private legacyDropped = false;
  private rev = 0;
  /** The run lineage this tab plays (from the loaded run, or new at a fresh start). */
  runId = newId();
  /** The newest clear this tab knows of (ms). */
  private floor = 0;
  /** Other sessions' revisions of this run's lineage, as this tab last saw them (ownership check). */
  private readonly seen = new Map<string, number>();
  /** This tab's latest snapshot (to judge whether another tab is further along). */
  private mine: Pick<RunSave, 'bosses' | 'shrines' | 'time'> | null = null;
  /** Called once when another tab's write / clear makes this one stale. */
  onStale: (() => void) | null = null;

  constructor(
    private readonly storage: SaveStorage | null,
    readonly key: { level: string; seed: number },
    readonly practice: boolean,
    private readonly now: () => number = () => Date.now(),
    readonly session: string = newId(),
  ) {}

  get active(): boolean {
    return !!this.storage && !this.practice && !this.closed && !this.stale;
  }

  /** True once another tab has advanced or cleared this run: this tab no longer writes. */
  get isStale(): boolean {
    return this.stale;
  }

  /** This session's own key. */
  get ownKey(): string {
    return `${saveKey(this.key)}.${this.session}`;
  }

  private ours(k: string | null): boolean {
    const base = saveKey(this.key);
    return k === base || (!!k && k.startsWith(base + '.') && !k.slice(base.length + 1).includes('.'));
  }

  private scan(): Found[] {
    const out: Found[] = [];
    try {
      const keys: string[] = [];
      for (let i = 0; i < this.storage!.length; i++) {
        const k = this.storage!.key(i);
        if (k && this.ours(k)) keys.push(k);
      }
      for (const k of keys) out.push({ key: k, rec: readRecord(this.storage!.getItem(k), this.key) });
    } catch {
      /* storage blocked (private mode, sandboxed iframe): nothing stored */
    }
    return out;
  }

  /** The newest clear across `found`, and the most advanced live run above it. */
  private static pick(found: Found[]): { floor: number; best: RunSave | null } {
    let floor = 0;
    for (const f of found) {
      if (f.rec.kind === 'cleared') floor = Math.max(floor, f.rec.at);
      else if (f.rec.kind === 'save') floor = Math.max(floor, f.rec.save.floor ?? 0);
    }
    let best: RunSave | null = null;
    for (const f of found) {
      if (f.rec.kind !== 'save' || (f.rec.save.floor ?? 0) < floor) continue;
      if (!best || compareProgress(f.rec.save, best) > 0) best = f.rec.save;
    }
    return { floor, best };
  }

  private remove(k: string): void {
    try {
      this.storage!.removeItem(k);
    } catch {
      /* blocked */
    }
  }

  /** The most advanced live run for this level + seed (null: none, or cleared). Adopts its lineage and floor. */
  load(): RunSave | null {
    if (!this.storage || this.practice) return null;
    const found = this.scan();
    const { floor, best } = RunStore.pick(found);
    this.floor = Math.max(this.floor, floor);
    this.seen.clear();
    if (best) {
      this.runId = best.runId ?? 'legacy';
      for (const f of found) if (f.rec.kind === 'save' && f.rec.save.runId === this.runId && f.rec.save.session) this.seen.set(f.rec.save.session, f.rec.save.rev ?? 0);
      this.mine = best;
    }
    // garbage-collect other sessions' dead records and superseded tombstones (never the picked run, never the newest clear
    // unless a live save carries its floor)
    const floorCarried = found.some((f) => f.rec.kind === 'save' && (f.rec.save.floor ?? 0) >= floor && f.rec.save.session !== undefined);
    for (const f of found) {
      if (f.key === this.ownKey) continue;
      if (f.rec.kind === 'save' && f.rec.save !== best && (f.rec.save.floor ?? 0) < floor) this.remove(f.key);
      else if (f.rec.kind === 'cleared' && (f.rec.at < floor || (f.rec.at === floor && floorCarried))) this.remove(f.key);
      else if (f.rec.kind === 'none') this.remove(f.key); // corrupt / foreign-version leftovers
    }
    return best;
  }

  private goStale(): void {
    if (this.stale) return;
    this.stale = true;
    this.onStale?.();
  }

  /** Write `s` to this session's own key. Returns whether it was written (false: inert, unchanged, or storage refused). */
  write(s: RunSave): boolean {
    if (!this.active) return false;
    const body = serializeSave({ ...s, savedAt: 0, rev: 0, session: '', runId: '', floor: 0 });
    if (body === this.lastBody) return false;
    const rev = this.rev + 1;
    try {
      this.storage!.setItem(this.ownKey, serializeSave({ ...s, savedAt: this.now(), rev, session: this.session, runId: this.runId, floor: this.floor }));
    } catch {
      return false; // quota / blocked: the run goes on unsaved
    }
    this.rev = rev;
    this.lastBody = body;
    this.mine = s;
    if (!this.legacyDropped) {
      this.legacyDropped = true; // the pre-session shared key (older builds): superseded by this session's own key
      this.remove(saveKey(this.key));
    }
    return true;
  }

  private tombstone(): void {
    const at = Math.max(this.now(), this.floor + 1);
    const tomb: ClearedRecord = { cleared: true, rev: ++this.rev, session: this.session, at };
    try {
      this.storage!.setItem(this.ownKey, JSON.stringify(tomb));
    } catch {
      /* blocked storage: nothing to clear */
    }
    this.floor = at;
    this.lastBody = null;
  }

  /** New run / ?newrun: an unconditional fresh start (a tombstone newer than every run). `close` (default) also stops
   *  writing (New run right before the reload, whose pagehide must not write the old run back); ?newrun keeps saving the
   *  new run, under a new lineage. Practice never touches the save. */
  clear(close = true): void {
    if (this.practice || !this.storage) return;
    this.tombstone();
    this.runId = newId();
    this.seen.clear();
    this.mine = null;
    this.stale = false;
    if (close) this.closed = true;
  }

  /** Victory: clear the run only if this tab still owns it. Returns whether it cleared. Always stops writing. */
  finish(): boolean {
    if (this.practice || !this.storage) return false;
    const owned = !this.stale && this.owns();
    if (owned) this.tombstone();
    else this.remove(this.ownKey); // a stale victory leaves the active run alone (its own result screen still shows)
    this.closed = true;
    return owned;
  }

  /** No newer clear anywhere, and no other session has written this lineage past what this tab saw. */
  private owns(): boolean {
    for (const f of this.scan()) {
      if (f.key === this.ownKey) continue;
      if (f.rec.kind === 'cleared' && f.rec.at > this.floor) return false;
      if (f.rec.kind !== 'save') continue;
      const o = f.rec.save;
      if ((o.floor ?? 0) > this.floor) return false; // a run started after a clear this tab never saw
      if (o.runId === this.runId && o.session && (o.rev ?? 0) > (this.seen.get(o.session) ?? -1)) return false;
    }
    return true;
  }

  /** The window `storage` event: another tab wrote or cleared a key of this level + seed. */
  observe(key: string | null, newValue: string | null): void {
    if (this.practice || !this.storage || !this.ours(key) || key === this.ownKey || newValue === null) return;
    const r = readRecord(newValue, this.key);
    if (r.kind === 'cleared') {
      if (r.at > this.floor) this.goStale(); // cleared after this tab's floor: never write the old run back
      return;
    }
    if (r.kind !== 'save') return;
    const o = r.save;
    if ((o.floor ?? 0) > this.floor) return this.goStale(); // a fresh run began after a clear this tab never saw
    if (o.runId !== this.runId) return;
    if (!this.mine || compareProgress(o, this.mine) >= 0) this.goStale(); // another tab is at least as far along this run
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
