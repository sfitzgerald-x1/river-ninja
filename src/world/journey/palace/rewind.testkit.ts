// A DEATH IN A PALACE TEST, by the game's own rule (`src/game/worldReset.ts`): the world goes back to the last save point, then he is
// put there. It calls the game's functions with the hooks and in the order of `rewind` and `resumeAfterDeath` in `src/game/main.ts`; what
// these runs do not have (pickups, the keepers' line, bosses, the camera) is left out.
import type { BarredGates } from '../../../core/barredGates';
import type { Actor, EnemySpawn, Level, SimContext } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import type { Vec3 } from '../../../core/math';
import type { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import { dropInFlightProjectiles, previousShrinePos, resolveResumePose, resumePlayer, resumePoint } from '../../../game/resume';
import { fortGroups } from '../../../game/runSave';
import { pointOf, resetWorld, takeWorldPoint, type WorldPoint } from '../../../game/worldReset';
import { forgetSquads } from '../../../mechanics/enemies';
import { forgetWhites } from '../../../mechanics/phantom';
import type { Player } from '../../../mechanics/player';
import { fireField } from '../../../mechanics/shared/fire';

export interface RewindRun {
  sim: Sim;
  level: Level;
  player: Player;
  gates: BarredGates;
  /** The enemies this run started with: they, and nobody else of the level, can come back. */
  spawns: readonly EnemySpawn[];
  /** Where the run began: he comes back here while no shrine is reached. */
  runSpawn: { pos: Vec3; yaw: number };
  /** A run started from a save: who is dead in it. */
  killed?: readonly number[];
  /** What else forgets the life before (the battles). */
  forget?: () => void;
}

export interface WorldRewind {
  /** The world at the last save point. */
  readonly point: WorldPoint;
  /** Sim time at which it was taken. */
  readonly takenAt: number;
  /** A save point was reached: call it once the step's gates have been judged. */
  take(): void;
  /** The death's end: the world back to the point, and he at this shrine (null: where the run began). `back`: the ids that came in. */
  rewind(shrineId: number | null): { back: number[]; pose: ReturnType<typeof resolveResumePose> };
}

/** Make it once the run's enemies are in and its gates restored, before the first step. One run at a time: `components` spawns with the
 *  combat kit of the player made last, so rewind a run before the next one is started. */
export function worldRewind(run: RewindRun): WorldRewind {
  const { sim, level, player, gates } = run;
  const spawns: EnemySpawn[] = run.spawns.map((e) => ({ ...e, pos: { ...e.pos } }));
  const runSpawn = { pos: { ...run.runSpawn.pos }, yaw: run.runSpawn.yaw };
  const groups = fortGroups(level), beaten: ReadonlySet<number> = new Set<number>();
  let point: WorldPoint = { ...pointOf({ killed: [...(run.killed ?? [])], spent: [], opened: [] }), opened: gates.openedIds() };
  let takenAt = sim.time;
  const killed = new Set<number>(point.killed);
  sim.events.on('hit', (e) => {
    if (e.killed && e.targetId !== player.id && e.targetId < 10_000) killed.add(e.targetId);
  });
  const ctx = (): SimContext => sim.context(emptyInput(), FIXED_DT);
  return {
    get point() { return point; },
    get takenAt() { return takenAt; },
    take() {
      point = takeWorldPoint(sim.actors, killed, groups, beaten, gates.openedIds(), []);
      takenAt = sim.time;
    },
    rewind(shrineId) {
      const back = resetWorld<SimContext, Actor>(sim, point, spawns, groups, beaten, [], ctx(), {
        forget: () => {
          forgetSquads(sim.physics);
          forgetWhites(sim.physics);
          dropInFlightProjectiles(sim);
          fireField(sim.physics).clear(ctx());
          run.forget?.();
        },
        shut: (opened) => gates.reset(opened),
        refill: () => [], // (no pickup is ever taken in these runs)
        spawn: (s) => components.spawnSome(sim, level, s),
        settle: () => gates.restore(),
      });
      components.forgetKills(back);
      killed.clear();
      for (const id of point.killed) killed.add(id);
      // (after the world: his place is judged against the bars that are down again)
      const pt = resumePoint(level, shrineId, runSpawn);
      const pose = resolveResumePose(sim.physics, pt, null, runSpawn.pos, previousShrinePos(level, pt.shrineId));
      resumePlayer(player, pose.pos, ctx());
      return { back, pose };
    },
  };
}
