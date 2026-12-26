// The run save (user: "Reloading the site should start you back at the last checkpoint with the latest timer"). Owned by
// the captain. Pure: no DOM, no three; the game passes `localStorage` (or nothing) as the storage.
//
// One save per level and seed (`river-ninja.run.<level>.<seed>`), written by ONE tab at a time (RunStore: the Web Locks
// API picks the writer; other tabs play but never save). It holds everything a resume needs: the last village
// shrine reached (and its validated resume pose), the run clock, kills (+ the spawn ids already counted), deaths, the
// bosses beaten, the abilities granted, the spawn ids that stay dead and the spent pickups.
//   - practice starts (?at=…) never read or write it (RunStore with practice = true is inert);
//   - a victory clears it, and so does "New run" (?newrun or the pause-screen button);
//   - escorts of a boss that is NOT beaten are never persisted as dead (Mechanics Lead amendment): the whole group comes
//     back fresh on every resume until the boss falls, then the whole group stays dead for good;
//   - so are the members of a heart battle (Level.battles) that is not won, by the same rule.
import type { EnemySpawn, AbilityId, BossId, BossSplit, Level } from '../core/contract';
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
  /** UNUSED, written empty: fort ids whose shrine bell had been rung, from when a boss's ability waited at his bell. Kept so
   *  old saves and older builds still read each other's; the abilities come from `beaten`. */
  rung: number[];
  /** Written for older builds, which read it. This one grants nothing from it: abilities follow from `beaten`
   *  (`provenWins`, BossPowers.resume). */
  abilities: AbilityId[];
  // `killed`, `spent` and `opened` are the world as it stood at the LAST SAVE POINT (worldReset.ts), written only there:
  // whoever fell since is alive again after a death and after a reload alike.
  /** Spawn ids that stay dead (ordinary enemies; never the escort of an unbeaten boss). */
  killed: number[];
  /** Spawn ids already counted as kills (each counts at most once, so a respawned escort adds nothing). */
  counted: number[];
  /** Spent pickup ids. */
  spent: number[];
  /** Lifted barred gates (BarredGate.id): they stay open. Absent on levels without barred gates and in older saves. */
  opened?: number[];
  /** Barred gates with keepers he has reached (gateKeepers.ts): their line and marks are shown from then on. Absent = none. */
  reached?: number[];
  savedAt: number;
  /** Monotonic revision of the stored record (stamped by RunStore: each write is the stored rev + 1). */
  rev?: number;
  /** The level's SHAPE when the save was written (`levelShape`). The saved `pose` is world coordinates, so it is only
   *  trusted on a level of the same shape; on any other (a reshaped or stretched level, or a save from before this
   *  field existed) the resume falls back to the shrine's own position (`resumePoseOf`). Ids (shrines, spawns, pickups)
   *  are stable across reshapes, so everything else in the save still applies. */
  shape?: string;
  /** Crossings (Crossing.id) he has crossed: their hint is not shown again (crossingHints.ts). Absent = none. */
  crossed?: number[];
  /** The map's edition the run was last played on (mapEdition.ts). Absent = the first. */
  edition?: number;
  /** Hidden finds taken (Find.id), ascending: his from the step he takes them, so no part of the save point. Absent = none. */
  finds?: number[];
  /** The shurikens this run began with (finds.ts). Absent = an old run (OLD_RUN_SHURIKENS). */
  startShurikens?: number;
  /** Heart battles won (Battle.groupId), ascending: from the step each is won, so no part of the save point. Absent = none. */
  battles?: number[];
  /** Those whose well he has drunk from, ascending (battles.ts): each is one heart more. Absent = none. */
  wells?: number[];
  /** The hearts he had from kills, wells not counted: the least this run ever has (hearts.ts). Absent = by its counted kills. */
  hearts?: number;
  /** Cinematic entrances he has watched or skipped (GameEvents.bossEntrance.id), sorted: these can be skipped (bossEntrance.ts).
   *  His from the step each ends, so no part of the save point. Absent = none. */
  seenEntrances?: string[];
  /** Seasons of the temple garden's battle he has won, 1 to 4, always in their order (gardenSeasonSave.ts). Written between two seasons,
   *  never in a fight. Absent = none. */
  gardenSeasons?: number;
  /** Unique player kills by `hit.kind === 'assassination'`. Absent on old saves (never invented as 0). */
  assassinations?: number;
  /** Per-boss splits in `BOSS_ORDER`. Absent on old saves. */
  splits?: BossSplit[];
}

const shapes = new WeakMap<Level['terrain'], string>();
/** A compact signature of the level's ground: any reshape that moves world coordinates (a stretch inserting rows, a
 *  re-origined or re-celled terrain) changes it, and so does raising or lowering the ground on the same grid (the rounded
 *  sum of its heights). Worked out once per terrain: the save is written often. */
export function levelShape(level: Pick<Level, 'terrain'>): string {
  const t = level.terrain;
  let s = shapes.get(t);
  if (s === undefined) {
    let sum = 0;
    for (const h of t.heights) sum += h;
    s = `${t.originX},${t.originZ},${t.cellSize},${t.cols}x${t.rows},${Math.round(sum)}`;
    shapes.set(t, s);
  }
  return s;
}

/** The saved pose to resume at, or null (resume at the shrine's own position) when the save was written on a level of
 *  another shape, or before saves recorded their shape. */
export function resumePoseOf(save: Pick<RunSave, 'pose' | 'shape'>, level: Pick<Level, 'terrain'>): SavedPose | null {
  return save.pose && save.shape === levelShape(level) ? save.pose : null;
}

/** Which designed level a page loads: always THE JOURNEY. The older levels are no longer played on their own, so an old
 *  link (`?level=ascent`, `?level=valley`) lands on the journey, like any other `?level=…`. */
export function levelOf(_q: URLSearchParams): 'journey' {
  return 'journey';
}

/** Which level (and seed) a page loads, mirroring chooseLevel (the journey, whatever `?level=` says; ?test the greybox): the
 *  save key. A save an old ascent run left (`river-ninja.run.ascent.<seed>`) is never read, written or removed. */
export function levelKey(q: URLSearchParams): { level: string; seed: number } {
  if (q.has('test')) return { level: 'test', seed: 0 };
  const seed = Math.floor(Number(q.get('seed') ?? 1));
  return { level: levelOf(q), seed: Number.isFinite(seed) && seed > 0 ? seed : 1 };
}

export const saveKey = (k: { level: string; seed: number }): string => `${SAVE_PREFIX}.${k.level}.${k.seed}`;

/** A practice start never touches the save: any `?at=` (valid or not) or `?skip=` marks the page as practice. */
export const isPractice = (q: URLSearchParams): boolean => q.has('at') || q.has('skip') || q.has('bosshp');

export interface SaveStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const nums = (v: unknown): number[] | null => (Array.isArray(v) && v.every((n) => typeof n === 'number' && Number.isFinite(n)) ? (v as number[]) : null);
/** The non-empty strings of a list, sorted, each once; anything else in it, or no list at all, is passed over. */
const texts = (v: unknown): string[] => (Array.isArray(v) ? [...new Set((v as unknown[]).filter((s): s is string => typeof s === 'string' && s.length > 0))].sort() : []);
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Parse and validate a stored save; null when absent, corrupt, from another version, or for another level / seed. */
/** The boss count its beaten forts prove (RunTracker's rule: the leading bosses of BOSS_ORDER, in order). */
function provenBosses(beaten: readonly BeatenFort[]): number {
  const won = new Set(beaten.map((b) => b.boss));
  let n = 0;
  while (n < BOSS_ORDER.length && won.has(BOSS_ORDER[n])) n++;
  return n;
}

/**
 * What a loaded save has really won, by the level it is loaded into: each beaten fort counts for the boss the level puts
 * there, whatever name the save has for him (old saves may have none), and one with no boss in the level (a closed arena, an
 * unknown fort) does not count. Everything a win gives follows from this list alone: the boss count, the way open, his
 * ability. Call before `applySaveToLevel`, which removes the spawns. (The greybox's shogun has no name: beaten, but he gives
 * nothing.)
 */
export function provenWins(save: RunSave, level: Pick<Level, 'forts' | 'spawns'>): RunSave {
  const beaten: BeatenFort[] = [];
  for (const { fortId } of save.beaten) {
    const fort = level.forts.find((f) => f.id === fortId);
    const boss = fort && level.spawns.enemies.find((e) => e.id === fort.bossSpawnId);
    if (boss && !beaten.some((b) => b.fortId === fortId)) beaten.push(boss.boss ? { fortId, boss: boss.boss } : { fortId });
  }
  return { ...save, beaten, bosses: provenBosses(beaten) };
}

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
  const rung = nums(o.rung) ?? []; // unused (see RunSave.rung): never a reason to lose the run
  const killed = nums(o.killed);
  const counted = nums(o.counted);
  const spent = nums(o.spent);
  const reached = nums(o.reached); // (optional, as `opened`)
  const opened = nums(o.opened); // optional: a missing or malformed list means none (never a reason to lose the run)
  const crossed = nums(o.crossed); // optional: missing or damaged = none, never a reason to lose the run
  const finds = nums(o.finds); // optional: missing or damaged = none, never a reason to lose the run
  const battles = nums(o.battles); // optional, as `finds`
  const wells = nums(o.wells); // optional, as `finds`
  const hearts = fin(o.hearts) && Number.isInteger(o.hearts) && o.hearts > 0 ? o.hearts : null; // (else by its counted kills)
  const seenEntrances = texts(o.seenEntrances); // optional: whatever is damaged in it is left out, never a reason to lose the run
  const gardenSeasons = fin(o.gardenSeasons) && Number.isInteger(o.gardenSeasons) && o.gardenSeasons >= 1 && o.gardenSeasons <= 4 ? o.gardenSeasons : null; // (anything else: none won)
  const assassinations = fin(o.assassinations) && Number.isInteger(o.assassinations) && o.assassinations >= 0 ? o.assassinations : null; // absent on old saves
  const splits: BossSplit[] | null = Array.isArray(o.splits)
    ? (o.splits as unknown[])
        .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object' && BOSS_ORDER.includes((s as BossSplit).boss) && fin((s as BossSplit).at) && (s as BossSplit).at >= 0)
        .map((s): BossSplit => ({
          boss: s.boss as BossId,
          at: s.at as number,
          ...(fin(s.fight) && s.fight >= 0 ? { fight: s.fight } : {}),
        }))
    : null;
  const start = fin(o.startShurikens) && Number.isInteger(o.startShurikens) && o.startShurikens > 0 ? o.startShurikens : null; // (else an old run)
  if (!shrines || !killed || !counted || !spent) return null;
  if (o.shrine !== null && !fin(o.shrine)) return null;
  if (!Array.isArray(o.beaten) || !o.beaten.every((b) => b && typeof b === 'object' && fin((b as BeatenFort).fortId))) return null;
  const abilities = (Array.isArray(o.abilities) ? (o.abilities as unknown[]) : []).filter((a): a is AbilityId => (ABILITY_ORDER as readonly unknown[]).includes(a));
  // consistency: the boss count is what the beaten forts prove (RunTracker's rule: the leading bosses of BOSS_ORDER, in
  // order), whatever the stored number says; only beaten forts can have a rung bell
  // (a boss name nobody knows is dropped; `provenWins` then puts every name right by the level)
  const beaten = (o.beaten as BeatenFort[]).map((b) => (b.boss && BOSS_ORDER.includes(b.boss) ? { fortId: b.fortId, boss: b.boss } : { fortId: b.fortId }));
  const bosses = provenBosses(beaten);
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
    ...(opened ? { opened } : {}),
    ...(reached ? { reached } : {}),
    savedAt: fin(o.savedAt) ? o.savedAt : 0,
    rev: fin(o.rev) ? o.rev : 0,
    ...(typeof o.shape === 'string' ? { shape: o.shape } : {}),
    ...(crossed ? { crossed } : {}),
    ...(fin(o.edition) ? { edition: o.edition } : {}),
    ...(finds ? { finds } : {}),
    ...(start !== null ? { startShurikens: start } : {}),
    ...(battles ? { battles } : {}),
    ...(wells ? { wells } : {}),
    ...(hearts !== null ? { hearts } : {}),
    ...(seenEntrances.length ? { seenEntrances } : {}),
    ...(gardenSeasons !== null ? { gardenSeasons } : {}),
    ...(assassinations !== null ? { assassinations } : {}),
    ...(splits !== null ? { splits } : {}),
  };
}

/** (an empty `seenEntrances` and a `gardenSeasons` of 0 are not written: the same as none) */
export const serializeSave = (s: RunSave): string =>
  JSON.stringify({ ...s, seenEntrances: s.seenEntrances?.length ? s.seenEntrances : undefined, gardenSeasons: s.gardenSeasons ? s.gardenSeasons : undefined });

/** The part of the Web Locks API the store uses (`navigator.locks`). */
export interface LockManagerLike {
  request(name: string, options: { ifAvailable: true }, callback: (lock: unknown) => Promise<void> | void): Promise<unknown>;
}

/** Names one stored record exactly, short enough for a URL (FNV-1a of its text, and its length). */
function printOf(raw: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < raw.length; i++) h = Math.imul(h ^ raw.charCodeAt(i), 0x01000193);
  return `s${(h >>> 0).toString(36)}-${raw.length.toString(36)}`;
}

/** One read of a key: its text (null: nothing there), or that it could not be read. Never read twice for one decision: two
 *  reads can disagree. */
type Slot = { readonly ok: true; readonly text: string | null } | { readonly ok: false };

export type StoreRole = 'practice' | 'pending' | 'writer' | 'reader' | 'gone';
/** Why a page is read-only: another tab holds the lock, or this browser cannot give the guarantee (no Web Locks, or the
 *  lock manager failed). */
export type ReaderReason = 'other-tab' | 'unsupported';
/** ms the browser has to answer about the lock before nobody waits for it any more (it always should, at once). */
export const LOCK_WAIT_MS = 5000;

/**
 * The run save for one level + seed, with ONE writer at a time (no cross-tab merging: localStorage has no
 * compare-and-set).
 *
 * - Every page READS the single key at boot (load; synchronous, so the level can be built from it).
 * - acquire() (once per document): `navigator.locks.request(<saveKey>, { ifAvailable: true })`, held until release()
 *   on pagehide. The holder is THE writer: it saves and clears (victory, New run, ?newrun). A tab that does not get the
 *   lock plays but never writes (`reader`). Closing the writer frees the lock; the next page opened becomes the writer
 *   and loads the latest save.
 * - If the save changed between this page's boot read and getting the lock (the previous writer's last flush), the
 *   lock is handed straight back and `onConflict` fires (the game reloads before the run starts): never written over.
 * - release() (pagehide) ends this document's store for good (`gone`): no more writes, and a lock grant that arrives
 *   after it is handed straight back and ignored. A document restored from the bfcache is never resumed: the game
 *   reloads it, and the fresh page reads the key and asks for the lock like any new page.
 * - FAIL CLOSED: no navigator.locks, or any lock failure (a synchronous throw, a rejection — also AFTER a grant, e.g. a
 *   revoked lock): the page still loads the save (resume works) but is read-only (`reader`, reason 'unsupported'); a
 *   writer is demoted at once; every route to read-only calls `onReader` once.
 * - Practice: inert. Writes are deduped (an identical snapshot is not rewritten), never throttled by time; ordering is
 *   the record's monotonic `rev`, never the wall clock; storage / lock failures never throw. Keys other than this
 *   level + seed's are never touched.
 * - READ-ONLY UNLESS WRITING IS PROVEN SAFE (`proven`): the storage takes a test write, the save's slot can be read ("could
 *   not read" is never "nothing there"), and what it holds is nothing, a save this build can read, or a record it cannot
 *   (damaged, or a later version's) that is, or can be, backed up in `<key>.unread`. Decided once at startup, and again under
 *   the writer lock before anything is cleared or written; each decision, and the clear or write that follows it, works on
 *   ONE read of the slot (`Slot`), handed on as a value. (A `<key>.probe` whose removal failed may stay: harmless.) Without the proof the page is a `reader` ('unsupported'): the run
 *   plays on and nothing in storage changes. The backup is made once, before the record is first written over or cleared,
 *   and never replaced: a second, different unreadable record stays where it is, and the page stays read-only.
 */
export class RunStore {
  role: StoreRole;
  private lastBody: string | null = null;
  private closed = false;
  private requested = false;
  /** The slot's text as this page read it at startup, to detect a write between that read and the lock. */
  private bootRaw: string | null = null;
  /** The save load() returned, as `printOf` names it. */
  private shown: string | null = null;
  /** ?newrun / New run asked for before the lock was granted: done when it is; `only`: for that record alone. */
  private newRunPending: { only?: string } | null = null;
  private releaseLock: (() => void) | null = null;
  private settle!: (role: StoreRole) => void;
  /** Resolves once with the role the lock gave this page; with 'pending' if there was no answer LOCK_WAIT_MS after it was asked for. */
  readonly settled = new Promise<StoreRole>((done) => (this.settle = done));
  /** `keep` had the lock and the storage refused the write (full): the player has to be told that his answer is not stored. */
  refused = false;
  /** This page became read-only (once): another tab is the writer, or this browser cannot guarantee one writer. */
  onReader: ((reason: ReaderReason) => void) | null = null;
  readerReason: ReaderReason | null = null;
  /** The save changed between this page's boot read and getting the lock. */
  onConflict: (() => void) | null = null;

  constructor(
    private readonly storage: SaveStorage | null,
    readonly key: { level: string; seed: number },
    readonly practice: boolean,
    private readonly locks: LockManagerLike | null = null,
  ) {
    this.role = practice || !storage ? 'practice' : 'pending'; // pending: read-only until the lock says otherwise
    if (this.role === 'practice') this.settle(this.role);
  }

  get name(): string {
    return saveKey(this.key);
  }

  /** May this tab write right now? */
  get active(): boolean {
    return this.role === 'writer' && !this.closed;
  }

  private read(name: string): Slot {
    try {
      return { ok: true, text: this.storage!.getItem(name) };
    } catch {
      return { ok: false };
    }
  }

  /** Is it proven that writing here is safe, the save's slot having been read as `slot` (see the class comment)? Changes
   *  nothing: its test write is taken back. */
  private proven(slot: Slot): boolean {
    try {
      const probe = `${this.name}.probe`;
      this.storage!.setItem(probe, '1');
      this.storage!.removeItem(probe);
    } catch {
      return false;
    }
    if (!slot.ok) return false;
    if (slot.text === null || parseSave(slot.text, this.key)) return true;
    const kept = this.read(this.aside);
    return kept.ok && (kept.text === null || kept.text === slot.text);
  }

  /** The startup decision: without proof this page never asks for the lock, and so never writes. */
  private decide(slot: Slot): void {
    if (this.role === 'pending' && !this.requested && !this.proven(slot)) this.toReader('unsupported');
  }

  private get aside(): string {
    return `${this.name}.unread`;
  }

  /** May the slot, read as `slot`, be written over or removed? An unreadable record is backed up first. */
  private mayReplace(slot: Slot): boolean {
    if (!slot.ok) return false;
    if (slot.text === null || parseSave(slot.text, this.key)) return true;
    const kept = this.read(this.aside);
    if (!kept.ok) return false;
    if (kept.text !== null) return kept.text === slot.text; // (another record's backup: neither is given up)
    try {
      this.storage!.setItem(this.aside, slot.text);
      return true;
    } catch {
      return false;
    }
  }

  private set(v: string): boolean {
    try {
      this.storage!.setItem(this.name, v);
      return true;
    } catch {
      return false; // quota / blocked: the run goes on unsaved
    }
  }

  /** Remove the record read as `slot`. False: it is still there. */
  private wipe(slot: Slot): boolean {
    if (!this.mayReplace(slot)) return false;
    try {
      this.storage!.removeItem(this.name);
    } catch {
      return false;
    }
    this.lastBody = null;
    return true;
  }

  /** Could this page keep an answer about the save? (Known at startup; whether another tab holds the lock is not.) */
  canKeep(): boolean {
    return this.role === 'pending' && !!this.locks;
  }

  /** Read the save (any role but practice). Call once at boot, before building the level. */
  load(): RunSave | null {
    if (this.role === 'practice') return null;
    const slot = this.read(this.name);
    this.decide(slot);
    if (!slot.ok) return null;
    const s = parseSave(slot.text, this.key);
    this.bootRaw = slot.text;
    this.shown = s ? printOf(slot.text!) : null;
    return s;
  }

  /** What "Start fresh" on the card must carry (`?newrun=…`): it is about the save this page read, and no other. */
  freshRequest(): string {
    return this.shown ?? '1';
  }

  /**
   * The page was opened with `?newrun=<ask>` (null: it was not). True: start a fresh run; the save is cleared once this page
   * is the writer. `1` or nothing: whatever is stored. Otherwise `ask` names one record (`freshRequest`): if another tab has
   * saved since, false, and nothing is cleared (the page loads the newer save, and asks again if it must). The same is
   * checked under the writer lock, where a difference is an `onConflict`.
   */
  openNewRun(ask: string | null): boolean {
    if (ask === null) return false;
    const only = ask === '' || ask === '1' ? undefined : ask;
    if (this.role !== 'practice') {
      const slot = this.read(this.name);
      this.decide(slot);
      if (only && !this.isStill(slot, only)) return false;
    }
    this.clear(false, only);
    return true;
  }

  /** Is what was read as `slot` the record `print` names, or nothing at all? A failed read is neither. */
  private isStill(slot: Slot, print: string): boolean {
    return slot.ok && (slot.text === null || printOf(slot.text) === print);
  }

  /** The one route to read-only (from `pending`, or a `writer` whose lock was revoked): records why, stops writing at
   *  once and calls onReader once. */
  private toReader(reason: ReaderReason): void {
    if (this.role !== 'pending' && this.role !== 'writer') return;
    this.releaseLock = null; // (a revoked lock is already gone)
    this.role = 'reader';
    this.readerReason = reason;
    this.settle(this.role);
    try {
      this.onReader?.(reason);
    } catch {
      /* a notice failing must not leave the store half-switched */
    }
  }

  /** Ask for the writer lock, once per document. Resolves with the role; never rejects. */
  acquire(): Promise<StoreRole> {
    if (this.role !== 'pending' || this.requested) return Promise.resolve(this.role);
    this.requested = true;
    if (!this.locks) {
      this.toReader('unsupported'); // no Web Locks: resume, but never write (fail closed)
      return Promise.resolve(this.role);
    }
    const late = setTimeout(() => this.settle(this.role), LOCK_WAIT_MS);
    void this.settled.then(() => clearTimeout(late));
    return new Promise<StoreRole>((resolve) => {
      const failed = () => {
        // any lock failure — before a grant, or a granted lock revoked / aborted later (the request rejects): read-only now,
        // with the notice; a writer is demoted the same way and never writes again
        this.toReader('unsupported');
        resolve(this.role);
      };
      let req: Promise<unknown>;
      try {
        req = this.locks!.request(this.name, { ifAvailable: true }, (lock) => {
          // a grant after release() (pagehide) belongs to a document that is going away: hand it back, take nothing
          if (this.role !== 'pending') {
            resolve(this.role);
            return;
          }
          if (!lock) {
            this.toReader('other-tab');
            resolve(this.role);
            return;
          }
          const slot = this.read(this.name); // the one read everything below works on
          if (!slot.ok || !this.proven(slot)) {
            this.newRunPending = null;
            this.toReader('unsupported'); // (the lock goes straight back)
            resolve(this.role);
            return;
          }
          const only = this.newRunPending?.only;
          if (this.newRunPending ? only && !this.isStill(slot, only) : slot.text !== this.bootRaw) {
            // the previous writer flushed after this page read the save: never overwrite or clear it
            this.newRunPending = null;
            this.role = 'reader';
            this.readerReason = 'other-tab';
            this.settle(this.role);
            resolve(this.role);
            this.onConflict?.();
            return; // the lock goes straight back (for the reloaded page)
          }
          if (this.newRunPending) this.wipe(slot);
          this.newRunPending = null;
          this.role = 'writer';
          this.settle(this.role);
          resolve(this.role);
          // hold the lock until release() (pagehide) or the page goes away
          return new Promise<void>((done) => (this.releaseLock = done));
        });
      } catch {
        failed(); // a synchronous throw from request()
        return;
      }
      Promise.resolve(req).catch(failed); // an asynchronous rejection
    });
  }

  /** pagehide, after the final flush: let go of the lock and end this document's store (no writes, no late grants). */
  release(): void {
    this.releaseLock?.();
    this.releaseLock = null;
    if (this.role !== 'practice') this.role = 'gone';
    this.settle(this.role);
  }

  /** Write `s` as the writer. Returns whether it was written (false: not the writer, closed, unchanged, or refused). */
  write(s: RunSave): boolean {
    if (!this.active) return false;
    const body = serializeSave({ ...s, savedAt: 0, rev: 0 });
    if (body === this.lastBody) return false;
    const slot = this.read(this.name);
    if (!slot.ok || !this.mayReplace(slot)) return false;
    const stored = parseSave(slot.text, this.key);
    const raw = serializeSave({ ...s, savedAt: Date.now(), rev: (stored?.rev ?? 0) + 1 });
    if (!this.set(raw)) return false;
    this.lastBody = body;
    return true;
  }

  /** The player's answer about the save this page read, given before the run starts, maybe before the lock is even asked for: written as soon
   *  as this page is the writer. Resolves when that is done (true), or when it is known that it will not be (false: another tab's run, no
   *  answer about the lock, a refused write). Never written later than that: by then the run itself saves. */
  async keep(s: RunSave): Promise<boolean> {
    if ((await this.settled) !== 'writer') return false;
    const kept = this.write(s);
    this.refused = !kept && this.active;
    return kept;
  }

  /** New run / ?newrun: an unconditional fresh start in the writer (asked before the lock: done once it is granted; a
   *  reader cannot clear). `close` (default) also stops writing (New run right before the reload, whose pagehide must not
   *  write the old run back); ?newrun keeps saving the new run. `only`: just the record it names (`openNewRun`). Returns
   *  whether the save was cleared, or will be once this page has the lock; false when the removal failed. */
  clear(close = true, only?: string): boolean {
    let cleared = false;
    if (this.active) {
      const slot = this.read(this.name);
      cleared = (!only || this.isStill(slot, only)) && this.wipe(slot);
    }
    if (this.role === 'pending') {
      this.newRunPending = { only };
      cleared = true;
    }
    if (close) this.closed = true;
    return cleared;
  }

  /** Victory: the writer clears the save; any other tab writes nothing. Always stops writing. */
  finish(): boolean {
    const cleared = this.active && this.wipe(this.read(this.name));
    this.closed = true;
    return cleared;
  }
}

/** Minimal window surface for the page lifecycle (tests pass a fake). */
export interface PageLifecycle {
  addEventListener(type: 'pagehide' | 'pageshow', fn: (e: { persisted?: boolean }) => void): void;
}

/**
 * The page-lifecycle rule for the save: on `pagehide` the final flush, then release() (the document's store is done); a
 * document restored from the bfcache (`pageshow` with persisted) is never resumed: reload() at once, so the fresh page
 * reads the save and asks for the lock like any new page (its old callbacks die with it).
 */
export function bindPageLifecycle(win: PageLifecycle, store: RunStore, flush: () => void, reload: () => void): void {
  win.addEventListener('pageshow', (e) => {
    if (e.persisted) reload();
  });
  win.addEventListener('pagehide', () => {
    flush();
    store.release();
  });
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

/** By the level's data alone: a man who changes squads in the fight (the King sends bandits standing outside his arena to a squad
 *  of their own) stays the boss's, comes back with him, and is gone with him once he is beaten. On purpose: a reload can only know
 *  the data, and a death must do the same. A heart battle's members are its own, also inside a fort's walls: they neither come back
 *  with the boss nor go with him. */
export function fortGroups(level: Pick<Level, 'forts' | 'spawns' | 'battles'>, spawns = level.spawns.enemies): FortGroup[] {
  const own = new Set(level.battles?.map((b) => b.groupId));
  return level.forts.map((f) => {
    const boss = spawns.find((s) => s.id === f.bossSpawnId);
    const gid = boss ? boss.groupId : null;
    const ids = new Set(spawns.filter((s) => s.id === f.bossSpawnId || (!own.has(s.groupId) && (s.fortId === f.id || (gid !== null && s.groupId === gid)))).map((s) => s.id));
    return { fortId: f.id, bossSpawnId: f.bossSpawnId, groupId: gid, ids };
  });
}

/** The heart battles of a level, as `standing` and `persistableKilled` ask about them: like a fort, a battle that is won has its whole
 *  group dead, and one that is not has none of it dead. Only those with a `ground` or `companies`: without either the members merely take turns, and their
 *  dead are kept as anybody's. */
export interface HeldBattles {
  /** Each battle's members (spawn ids) by its groupId. */
  groups: ReadonlyMap<number, ReadonlySet<number>>;
  /** The battles won. Also ids this map does not have: they touch nothing. */
  won: ReadonlySet<number>;
}
export const NO_BATTLES: HeldBattles = { groups: new Map(), won: new Set() };
export const heldBattles = (level: Pick<Level, 'battles' | 'spawns'>, won: ReadonlySet<number>): HeldBattles => ({
  groups: new Map((level.battles ?? []).filter((b) => b.ground || b.companies?.length).map((b) => [b.groupId, new Set(level.spawns.enemies.filter((e) => e.groupId === b.groupId).map((e) => e.id))])),
  won,
});
/** The battles a save has won: one whose well is drunk counts as won too. */
export const wonBattles = (save: Pick<RunSave, 'battles' | 'wells'> | null): Set<number> => new Set([...(save?.battles ?? []), ...(save?.wells ?? [])]);

/** The killed spawn ids worth persisting: never a member of an unbeaten fort's group or of a battle not won (they come back fresh). */
export function persistableKilled(killed: Iterable<number>, groups: readonly FortGroup[], beatenFortIds: ReadonlySet<number>, battles: HeldBattles = NO_BATTLES): number[] {
  const pending = new Set<number>();
  for (const g of groups) if (!beatenFortIds.has(g.fortId)) for (const id of g.ids) pending.add(id);
  for (const [groupId, ids] of battles.groups) if (!battles.won.has(groupId)) for (const id of ids) pending.add(id);
  const out: number[] = [];
  for (const id of killed) if (!pending.has(id)) out.push(id);
  return out.sort((a, b) => a - b);
}

/** The spawns that stand in the world: all but the dead and the whole group of every beaten fort and every battle won. A load and a death both ask
 *  this, so they agree. An unbeaten fort's people always stand again, also those an older save lists as killed: they may have
 *  joined the fort since. The same for a battle not won. */
export function standing(spawns: readonly EnemySpawn[], groups: readonly FortGroup[], beaten: ReadonlySet<number>, killed: Iterable<number>, battles: HeldBattles = NO_BATTLES): EnemySpawn[] {
  const dead = new Set(persistableKilled(killed, groups, beaten, battles));
  for (const g of groups) if (beaten.has(g.fortId)) for (const id of g.ids) dead.add(id);
  for (const [groupId, ids] of battles.groups) if (battles.won.has(groupId)) for (const id of ids) dead.add(id);
  return spawns.filter((s) => !dead.has(s.id));
}

/**
 * Apply a save to the level BEFORE the player, enemies, GateController and renderers exist (like applyDebugStart): drop
 * the spawns that stay dead (killed ids, and the WHOLE group of every beaten fort and every battle won), open beaten forts' exit seals, and
 * remove spent pickups and the finds he has. Returns the spawn ids removed.
 */
export function applySaveToLevel(level: Level, save: Pick<RunSave, 'beaten' | 'killed' | 'spent' | 'finds' | 'battles' | 'wells'>): number[] {
  const beaten = new Set(save.beaten.map((b) => b.fortId));
  const left = standing(level.spawns.enemies, fortGroups(level), beaten, save.killed, heldBattles(level, wonBattles(save)));
  for (const f of level.forts) if (beaten.has(f.id)) f.seal = undefined;
  const removed = level.spawns.enemies.filter((e) => !left.includes(e)).map((e) => e.id);
  level.spawns.enemies = left;
  if (level.pickups && save.spent.length) {
    const spent = new Set(save.spent);
    level.pickups = level.pickups.filter((p) => !spent.has(p.id));
  }
  if (level.finds && save.finds?.length) {
    const taken = new Set(save.finds);
    level.finds = level.finds.filter((f) => !taken.has(f.id));
  }
  return removed;
}
