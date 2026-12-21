// A fixed-pose (&stand=) perf run starts the way real play reaches that point: with every fort the route has already
// passed BEATEN (Captain, 2026-12-21). Without it a stand past the Bandit King's camp measured him dormant and warming
// his ground grids 700 m away (0.7 ms a step, 2–3.4 ms spikes), a state no run can reach: every real run starts inside
// 300 m of his post and beats him before going on.
//
// How: the game's own fort skip, the debug start (`?at=x,y,z&skip=n`, src/game/debugStart.ts), applied by the game
// before the player and enemies exist: each skipped fort's whole garrison is not spawned and its exit seal opens — what
// beating it leaves behind (the save path, runSave.applySaveToLevel, removes the same garrisons and opens the same
// seals; a debug start is also never saved, so a perf run never touches the player's run save). The perf page works out
// n from the level and the route before the game reads its URL. Routes (?run without &stand) start where the game
// starts (or at an `?at=` section, which already skips its own forts) and are left alone.
import type { Level } from '../core/contract';
import type { Rail } from './route';

/** Number of the level's forts, in order, the route has already passed at x / z: forts are skipped as a prefix (bossN
 *  needs bosses 1…N−1 beaten), up to the last fort whose centre lies before the point along the route. A fort the point
 *  stands inside is never passed (a stand in an arena measures that fight's place). */
export function fortsPassed(level: Pick<Level, 'forts'>, rail: Pick<Rail, 'project'>, x: number, z: number): number {
  const at = rail.project(x, z);
  let n = 0;
  level.forts.forEach((f, i) => {
    const b = f.bounds;
    if (x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z) return;
    if (rail.project((b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2) < at) n = i + 1;
  });
  return n;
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
