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

type FortGeom = Pick<Level['forts'][number], 'bounds' | 'courtyard' | 'gate' | 'entrances' | 'seal'>;
const mid = (b: { min: { x: number; z: number }; max: { x: number; z: number } }) => ({ x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2 });

/** Has a stand at x / z PASSED this fort, judged from the fort itself (Sol, #458: a projection onto the route put an
 *  off-centre stand behind the Shogun's hall back onto its approach)? The fort's way through runs from its entrance
 *  (the gate, else the first entrance, else the courtyard centre) to its exit seal; a stand is past it when it lies
 *  beyond the plane through the exit seal across that direction. A fort with no exit seal (the run's last hall) is
 *  passed beyond its far wall: the plane across the same direction through the farthest corner of its bounds. A stand
 *  inside the fort's bounds is never past it (a stand in an arena measures that fight). */
export function fortPassed(f: FortGeom, x: number, z: number): boolean {
  const b = f.bounds;
  if (x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z) return false;
  const door = f.gate ?? f.entrances[0];
  const from = door ? mid(door) : mid(f.courtyard);
  const exit = f.seal?.length ? mid(f.seal[0]) : null;
  const to = exit ?? mid(f.courtyard);
  let nx = to.x - from.x;
  let nz = to.z - from.z;
  const l = Math.hypot(nx, nz);
  if (l < 1e-6) return false; // no direction through the fort: never judged passed
  nx /= l;
  nz /= l;
  if (exit) return (x - exit.x) * nx + (z - exit.z) * nz > 0;
  let far = -Infinity;
  for (const cx of [b.min.x, b.max.x]) for (const cz of [b.min.z, b.max.z]) far = Math.max(far, (cx - to.x) * nx + (cz - to.z) * nz);
  return (x - to.x) * nx + (z - to.z) * nz > far;
}

/** Number of the level's forts, in order, a stand at x / z has passed (fortPassed): the leading run of passed forts
 *  (bossN needs bosses 1…N−1 beaten; the first fort not passed ends the count). */
export function fortsPassed(level: { forts: readonly FortGeom[] }, x: number, z: number): number {
  let n = 0;
  while (n < level.forts.length && fortPassed(level.forts[n], x, z)) n++;
  return n;
}

/** How far (m) a stand may be from the route and still be judged: wider than any fort (≤ 44 m across), so a stand in
 *  or beside a fort on the way is accepted; anything farther is off the way the run goes and is refused (fail closed:
 *  which forts it has "passed" means nothing out there). */
export const STAND_CORRIDOR = 60;

/** The stand start for a stand at x / z: the forts it has passed, or why it is refused. */
export function standPlan(level: { forts: readonly FortGeom[] }, rail: Pick<Rail, 'distance'>, x: number, z: number): { skip: number } | { error: string } {
  const off = rail.distance(x, z);
  if (off > STAND_CORRIDOR) return { error: `&stand=${x},${z} is ${off.toFixed(0)} m from the route (more than ${STAND_CORRIDOR} m): which forts it has passed is undefined — refusing` };
  return { skip: fortsPassed(level, x, z) };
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
