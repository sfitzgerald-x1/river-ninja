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

/** An explicit ?at= start together with a &stand= is refused (Sol, #458): the start decides which forts are beaten,
 *  so a stand elsewhere would be measured in a state no run reaches (at=start&stand=<leg 4> kept every boss up). */
export function atWithStandError(q: URLSearchParams, standGiven: boolean): string | null {
  return standGiven && q.has('at') ? `&stand= with an explicit ?at=${q.get('at')} is refused: the start decides which forts are beaten, not the stand — drop ?at= (the stand's own section decides)` : null;
}

/**
 * The stand start's wiring on the perf page, testable without one: `apply(level)` validates the stand against the level
 * (standPlan; a refusal THROWS, on every path) and, once accepted, hands the game its start query — applied again to
 * the level the game actually built, it re-judges the stand and refuses a different count; `fromPrebuilt(load)`
 * applies it to the prebuilt level the game will load, catching ONLY a failure to fetch or parse it (Sol, #458: a
 * refusal was swallowed with it, and the run booted with every boss up); `booted()` refuses a run where it was never
 * applied (the game neither built nor was the prebuilt level seen).
 */
export class StandStart {
  done = false;
  info: { at: string; section: string; requested: number } | null = null;
  constructor(
    private readonly stand: { x: number; z: number; y?: number },
    private readonly search: () => string,
    private readonly setSearch: (search: string) => void,
  ) {}
  apply(level: { sections?: readonly SectionLike[] }): void {
    const plan = standPlan(level, this.stand.x, this.stand.z);
    if ('error' in plan) throw new Error(`perf: ${plan.error}`);
    if (this.done) {
      // already accepted on another copy of the level (the prebuilt asset): the level the game actually built must agree
      // (a prebuilt asset the game rejected, e.g. hand-edited, may have carried another count: Sol, #458)
      if (plan.skip !== this.info!.requested || plan.section !== this.info!.section)
        throw new Error(`perf: &stand: the level the game built puts this stand at ${plan.section} with ${plan.skip} fort(s) behind it, the level it was accepted on at ${this.info!.section} with ${this.info!.requested} — refusing`);
      return;
    }
    const search = standStartSearch(this.search(), this.stand, plan.skip);
    if (search === null) throw new Error(`perf: ${atWithStandError(new URLSearchParams(this.search()), true)}`);
    this.setSearch(search);
    this.info = { at: new URLSearchParams(search).get('at')!, section: plan.section, requested: plan.skip };
    this.done = true;
  }
  async fromPrebuilt(load: () => Promise<{ sections?: readonly SectionLike[] } | null>): Promise<void> {
    let level: { sections?: readonly SectionLike[] } | null = null;
    try {
      level = await load();
    } catch {
      level = null; // fetch / parse failed: the build path (or booted()) decides
    }
    if (level) this.apply(level); // a refusal reaches the caller
  }
  booted(): void {
    if (!this.done) throw new Error('perf: &stand: the level was neither prebuilt here nor built by the game — refusing to run with the forts behind the stand unbeaten');
  }
}
