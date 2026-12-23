// COPY of the palace courts bench's src/mechanics/combat/standardPlayers.testkit.ts (thread 7c6773c9), taken 2026-12-22 21:46 UTC, NOT YET PROVEN
// there; only the import paths differ. To be replaced by his frozen file.
// THE STANDARD PLAYERS FOR EVERY BENCH (test-only). Two players, one code: ORDINARY is DECENT with the numbers in `PlayerSettings` changed.
// Copy this file with `fighter.ts` and `bench.ts` (its attacks are `decentBot`'s, its camera is `GameEye`).
//
// WHAT THE DECENT PLAYER IS, from the code of the palace's counted courts:
//   sees      through the game's own camera (GameEye); he goes for an enemy whether or not a wall is between them, unless the harness
//             hands him only those he saw within the last second
//   answers   an ordinary wind-up that STARTS within 3.2 m, `react` ± `jitter` s after it starts; a white assassin's strike the same time
//             after it LEAPS out of its portal; a heavy's blow by its own timing (`heavyPress`, from the warning, ± `jitter`), if he is
//             within 5.5 m of the heavy then. `miss` of each he does not answer at all. Every answer is one roll TOWARD the enemy
//   lags      0 to 3 frames, one number a fight (`lagFrames`): the harness queues his inputs by it
//   attacks   light swings only, at the nearest enemy within 3 m that is not striking; a press every 0.12 s at most, the next swing of a
//             combo pressed in its timed window ± 60 ms; otherwise he walks at the nearest enemy
//   NEVER     answers a thrown shuriken or an arrow, throws, charges, uses an ability, asks for a finisher, hides, retreats or heals
// WHAT HE IS NOT: a player for a BOSS. The Shogun's bench has its own (boss/measure.test.ts: 0.30 ± 0.05 s, 25 % missed, answers by attack).
import type { InputState } from '../../core/contract';
import { Rng } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import type { CharacterView } from '../../core/contract';
import type { BotSense } from '../combat/bench';
import { fighterBot, type GameEye, type Notice, type StrikeLog } from '../combat/fighter';

export interface PlayerSettings {
  /** s from the start of a wind-up, or from a white's leap, to his roll, and the spread around it */
  react: number;
  jitter: number;
  /** the share of strikes he never answers, a heavy's included */
  miss: number;
  /** s from a heavy's warning to his roll, by the kind of attack; for one not listed, `react` */
  heavyPress: Readonly<Record<string, number>>;
  /** added to every `heavyPress`, s */
  heavyLate: number;
}
export const DECENT: PlayerSettings = { react: 0.25, jitter: 0.04, miss: 0.2, heavyPress: { sweep: 0.58, slam: 0.67, thrust: 0.61, slash: 0.22 }, heavyLate: 0 };
/** Fixed by the Mechanics Lead on 2026-12-22, 21:44 UTC, before any of his fights had run: he misses two warnings in five and reacts at 0.33 s;
 *  everything else is DECENT's, a heavy's timings too. */
export const ORDINARY: PlayerSettings = { ...DECENT, react: 0.33, miss: 0.4 };

/** His input lag for a fight, frames: queue his inputs, and send one once more than this many wait. */
export const lagFrames = (seed: number): number => Math.floor(new Rng(seed * 7919 + 17).next() * 4);

export interface StandardOptions {
  eye: GameEye;
  seed: number;
  physics: PhysicsWorld;
  /** any enemy's view by id, those inside a portal too (`viewOf`) */
  view(id: number): CharacterView | null;
  /** the ids of the heavies */
  heavies?: ReadonlySet<number>;
}
export interface HeavyStrike { id: number; kind: string; at: number; miss: boolean; asked: number | null }

/** Ask it on EVERY step, with every event since the last: it keeps count of the strikes. null = nothing to do. */
export function standardPlayer(set: PlayerSettings, o: StandardOptions): { decide(s: BotSense): InputState | null; strikes: StrikeLog[]; heavy: HeavyStrike[] } {
  const notice: Notice = (s) => ({ at: (s.launchesAt ?? s.shownAt) + (set.react + (s.u * 2 - 1) * set.jitter), way: 'in' });
  const inner = fighterBot({ eye: o.eye, seed: o.seed, physics: o.physics, view: o.view, notice, miss: set.miss });
  const heavies = o.heavies ?? new Set<number>(), rng = new Rng(o.seed * 31 + 7), heavy: HeavyStrike[] = [];
  return {
    strikes: inner.strikes,
    heavy,
    decide(s) {
      for (const e of s.events) {
        const q = e.p as { enemyId?: number; kind?: string };
        if (e.type === 'enemyTelegraph' && heavies.has(q.enemyId!)) {
          const miss = rng.next() < set.miss;
          heavy.push({ id: q.enemyId!, kind: q.kind!, miss, at: e.time + (set.heavyPress[q.kind!] ?? set.react) + set.heavyLate + (rng.next() * 2 - 1) * set.jitter, asked: null });
        }
      }
      let roll: CharacterView | null = null;
      for (const k of heavy) {
        if (k.asked !== null || k.miss || s.t < k.at - 1e-9 || s.t > k.at + 0.1) continue;
        k.asked = s.t;
        const e = s.enemies.find((q) => q.id === k.id);
        if (e && s.dist(e) < 5.5) roll = e;
      }
      // (a heavy's wind-up is still a threat to his sword, but no wind-up for the 0.25 s answer)
      const i = inner.decide(heavies.size ? { ...s, enemies: s.enemies.map((e) => (heavies.has(e.id) && e.anim === 'windup' ? { ...e, anim: 'sweep' as const } : e)) } : s);
      return roll ? s.aim(s.chest(roll), ['forward'], ['dodge']) : i;
    },
  };
}
