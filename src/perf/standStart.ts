// A fixed-pose (&stand=) perf run starts the way real play reaches that point: with every fort the route has already
// passed BEATEN (Captain, 2026-12-21). Without it a stand past the Bandit King's camp measured him dormant and warming
// his ground grids 700 m away (0.7 ms a step, 2–3.4 ms spikes), a state no run can reach: every real run starts inside
// 300 m of his post and beats him before going on.
//
// How: the game's own fort skip, the debug start (`?at=x,y,z&skip=n`, src/game/debugStart.ts), applied by the game
// before the player and enemies exist: each skipped fort's whole garrison is not spawned and its exit seal opens — what
// beating it leaves behind (the save path, runSave.applySaveToLevel, removes the same garrisons and opens the same
// seals; a debug start is also never saved, so a perf run never touches the player's run save). The perf page takes n
// from the level's own sections (standPlan) before the game reads its URL. Routes (?run without &stand) start where the game
// starts (or at an `?at=` section, which already skips its own forts) and are left alone.
import type { Level } from '../core/contract';

/** How close (m, horizontal) a stand must be to an authored section to take that section's fort count. */
export const STAND_SNAP = 6;

type SectionLike = { id: string; pos: { x: number; z: number }; skip?: number };

/**
 * The stand start for a stand at x / z, from what the LEVEL says, never from geometry (Sol, #458: a projection onto the
 * route, then an entrance-to-seal plane, each counted a fort passed for a stand that was not past it). The level's own
 * authored sections (Level.sections: the game's `?at=<id>` starts) each carry the number of forts behind them
 * (`skip`, authored by the world coder, the very count the game's debug start applies for that section). A stand is
 * accepted only within STAND_SNAP m of a section, and takes that section's count; with no section that near, or with
 * two that near that disagree, it is refused (fail closed: the count cannot be established). Name the pose by its
 * section: stand at or beside one (e.g. leg4-forest (18, 568) for the assassin forest).
 */
export function standPlan(level: { sections?: readonly SectionLike[] }, x: number, z: number): { skip: number; section: string } | { error: string } {
  const secs = (level.sections ?? []).map((s) => ({ s, d: Math.hypot(s.pos.x - x, s.pos.z - z) })).sort((p, q) => p.d - q.d);
  const near = secs.filter((e) => e.d <= STAND_SNAP);
  if (!near.length) {
    const list = secs.slice(0, 3).map((e) => `${e.s.id} (${e.s.pos.x.toFixed(1)}, ${e.s.pos.z.toFixed(1)}; ${e.d.toFixed(0)} m)`).join(', ');
    return { error: `&stand=${x},${z} is not within ${STAND_SNAP} m of any of the level's sections, so the forts behind it are unknown — refusing. Nearest: ${list || 'none'}` };
  }
  const skips = new Set(near.map((e) => e.s.skip ?? 0));
  if (skips.size > 1) return { error: `&stand=${x},${z}: the sections within ${STAND_SNAP} m disagree on the forts behind them (${near.map((e) => `${e.s.id}: ${e.s.skip ?? 0}`).join(', ')}) — refusing` };
  return { skip: near[0].s.skip ?? 0, section: near[0].s.id };
}

/** The page query that starts the run AT the stand point with the first `n` forts beaten (the game's debug start), or
 *  null when the query already names a start (`at`: its own section decides what is skipped). */
export function standStartSearch(search: string, stand: { x: number; z: number; y?: number }, n: number): string | null {
  const q = new URLSearchParams(search);
  if (q.has('at')) return null;
  q.set('at', stand.y === undefined ? `${stand.x},${stand.z}` : `${stand.x},${stand.y},${stand.z}`);
  q.set('skip', String(n));
  return q.toString();
}

/** How many of the level's forts, in order, the game actually skipped: the leading forts whose boss was never spawned
 *  (read back after boot, so the report shows what the run measured, not what it asked for). */
export function fortsSkipped(level: Pick<Level, 'forts' | 'spawns'>): number {
  const spawned = new Set(level.spawns.enemies.map((e) => e.id));
  let n = 0;
  for (const f of level.forts) {
    if (spawned.has(f.bossSpawnId)) break;
    n++;
  }
  return n;
}
