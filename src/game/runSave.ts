// The run save (user: "Reloading the site should start you back at the last checkpoint with the latest timer"). Owned by
// the captain. Pure: no DOM, no three; the game passes `localStorage` (or nothing) as the storage.
//
// One save per level and seed (`river-ninja.run.<level>.<seed>`). It holds everything a resume needs: the last village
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
  };
}

export const serializeSave = (s: RunSave): string => JSON.stringify(s);

/** The save in storage for one level + seed. Inert for practice starts and after close() (victory / new run). Every write
 *  (shrine, boss, bell, death, and the pagehide / hidden flush) lands at once unless the snapshot is unchanged. */
export class RunStore {
  private lastBody: string | null = null;
  private closed = false;

  constructor(
    private readonly storage: SaveStorage | null,
    readonly key: { level: string; seed: number },
    readonly practice: boolean,
    private readonly now: () => number = () => Date.now(),
  ) {}

  get active(): boolean {
    return !!this.storage && !this.practice && !this.closed;
  }

  load(): RunSave | null {
    if (!this.storage || this.practice) return null;
    try {
      return parseSave(this.storage.getItem(saveKey(this.key)), this.key);
    } catch {
      return null; // storage blocked (private mode, sandboxed iframe)
    }
  }

  /** Write `s` (stamped with savedAt) unless it is identical to the last snapshot written: deduped, never throttled by
   *  time, so an unload flush right after an event save still lands any newer clock, kill or pickup. Returns whether it
   *  was written. */
  write(s: RunSave): boolean {
    if (!this.active) return false;
    const body = serializeSave({ ...s, savedAt: 0 });
    if (body === this.lastBody) return false;
    try {
      this.storage!.setItem(saveKey(this.key), serializeSave({ ...s, savedAt: this.now() }));
    } catch {
      return false; // quota / blocked: the run goes on unsaved
    }
    this.lastBody = body;
    return true;
  }

  /** Remove the save. `close` (default) also stops writing: a victory, or New run right before the reload (whose pagehide
   *  must not write the old run back). `?newrun` clears without closing: the new run saves as it goes. Practice never
   *  touches the save. */
  clear(close = true): void {
    if (this.practice || !this.storage) return;
    if (close) this.closed = true;
    try {
      this.storage.removeItem(saveKey(this.key));
    } catch {
      /* blocked storage: nothing to clear */
    }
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
