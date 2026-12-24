// THE FIGHT AT THE CAMPFIRE behind the Bandit King's fort (the place: campfire.ts; the levelled ring: ../campfireGround.ts): a berserker by the fire and two white
// assassins, of whom one always waits unseen. When all three have fallen in one life, the well opens and gives a heart. The rules of such a battle are the contract's
// (`Battle`) and mechanics/shared/battle.ts; here is only who stands where, and the level's entry, after the pattern of denFight.ts.
//
// THE LEAD: a berserker and two whites (b9dbe32c), one group, at most two up at once, nobody stands by. Nothing grows or stands on the ground where a white's warning
// could open unseen.
//
// OFF by default (`CAMPFIRE_FIGHT_ON`), and nothing without the place (`CAMPFIRE_ON`): the level is then exactly as without this code.
import type { Battle, EnemySpawn, Level } from '../../core/contract';
import { box3, yawOf, type Box3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import type { PostStretchJob } from '../ascent/journey';
import { CAMPFIRE } from './campfire';
import { feet } from './leg2';

type P2 = readonly [number, number];

export const CAMPFIRE_FIGHT_ON = { on: false };

const MOUTH: P2 = CAMPFIRE.lane.line[CAMPFIRE.lane.line.length - 1];

/** The ids and the group are FIXED: a save names its dead by id and the battle by its group. Never count them up or derive them */
export const CAMPFIRE_FIGHT = {
  group: 345,
  /** he sits by the fire, in sight as one steps out of the lane */
  berserker: { id: 2511, at: CAMPFIRE.posts.berserker as P2 },
  whites: [{ id: 2512, at: CAMPFIRE.posts.whites[0] as P2 }, { id: 2513, at: CAMPFIRE.posts.whites[1] as P2 }],
  /** s between one attack's end and the next warning: the lead's number to begin with */
  gap: 0.4,
  pressing: { max: 2, within: 6 },
  opening: { quiet: 1.5, alone: 5 },
  up: { max: 2 },
  /** the ground: the level ring as upright boxes, cut at r·√(k / steps); `lap`: m each reaches under its inner neighbour; `under`, `over`: m below and above the floor */
  ground: { r: CAMPFIRE.ring.r, steps: 5, lap: 0.1, under: 5, over: 30 },
  by: "the campfire's fight (leg 1)",
} as const;

/** The battle's ground: the ring, in strips along x, each as deep as the ring is at the strip's inner edge */
export function campfireGroundBoxes(): Box3[] {
  const { ring: { at: [cx, cz], y } } = CAMPFIRE, G = CAMPFIRE_FIGHT.ground;
  const out = (v: number) => Math.ceil(v * 1000 - 1e-6) / 1000;
  const edge = (k: number) => out(G.r * Math.sqrt(k / G.steps)), half = (k: number) => out(G.r * Math.sqrt(1 - k / G.steps));
  const strip = (x0: number, x1: number, deep: number) => box3(cx + x0, y - G.under, cz - deep, cx + x1, y + G.over, cz + deep);
  const boxes = [strip(-edge(1), edge(1), half(0))];
  for (let k = 1; k < G.steps; k++) boxes.push(strip(-edge(k + 1), -(edge(k) - G.lap), half(k)), strip(edge(k) - G.lap, edge(k + 1), half(k)));
  return boxes;
}

/** THE STEP: the three and the battle's entry, on the finished level. A post-stretch job: nobody counts on from ids given here */
export const campfireFightAfterStretch: PostStretchJob = (level: Level, _parts, stretch) => {
  const F = CAMPFIRE_FIGHT, hf = new Heightfield(level.terrain);
  const on = ([x, z]: P2) => feet((a, b) => hf.height(a, b), x, z);
  const [cx, cz] = CAMPFIRE.ring.at;
  const add = (id: number, at: P2, white: boolean) => {
    const spawn: EnemySpawn = {
      id, leg: 1, kind: 'ninja', class: white ? 'phantom' : 'berserker', pos: on(at), yaw: yawOf({ x: MOUTH[0] - at[0], y: 0, z: MOUTH[1] - at[1] }), groupId: F.group,
      // (in a battle with `up` a free place calls him, not his circle)
      ...(white ? { ambush: { at: on([cx, cz]), radius: CAMPFIRE.ring.r, unseen: true } } : {}),
    };
    level.spawns.enemies.push(spawn);
    if (stretch) (stretch.replaced ??= []).push({ kind: 'enemy', id, by: F.by, added: true });
  };
  add(F.berserker.id, F.berserker.at, false);
  for (const w of F.whites) add(w.id, w.at, true);
  const battle: Battle = { groupId: F.group, gap: F.gap, pressing: { ...F.pressing }, opening: { ...F.opening }, up: { ...F.up }, ground: campfireGroundBoxes(), well: on(CAMPFIRE.well.at) };
  level.battles = [...(level.battles ?? []), battle];
};
