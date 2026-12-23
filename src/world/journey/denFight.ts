// THE FIGHT IN THE DEN beside the Dragon Empress's castle (the place: den.ts; the levelled ground: ../empressDen.ts): a ronin, a sorcerer
// and a berserker hold the clearing with the great red maple; when all three have fallen in ONE life, the well at its foot opens and gives a
// heart. Two single red ninjas stand on the trail to it. The rules of such a battle are the contract's (`Battle`) and
// mechanics/shared/battle.ts; here is only who stands where, and the level's entry.
//
// THE USER: the ronin WAITS BY THE WELL and watches; when the sorcerer or the berserker falls, he draws and steps in. Any blow of the
// player's that reaches him brings him in at once, also one meant for somebody else (`standBy`). And: "there should be some enemies on the
// path as well": the two reds, to be sneaked past, run past or fought.
// THE LEAD: the three are ONE group; the ronin's fighting ground is the whole circle; nothing crosses the edge of the ground until the battle
// is won; the reward is the well. And no battle within 2 m of deep water: so the ground leaves out the circle's strip along the river.
//
// OFF by default (`DEN_FIGHT_ON`), and nothing without the place (`DEN_ON`): the level is then exactly as without this code.
//
// STILL MISSING before it can be switched on:
//  - the sorcerer's and the berserker's own part in battles (`BATTLE_READY` in mechanics/shared/battle.ts); the ronin has his;
//  - outside this file: `battles` in `LEVEL_FIELDS` (../stretch.test.ts names every field of a level).
//  - the owed rows below;
//  - the clearing's steep faces declared to the level's validator, with a row over the whole map: 8 to 13 a seed are not (World Terrain, ../empressDen.ts);
//  - the Empress's woods take the clearing's old ground (`EMPRESS_DEN_LAST.moved`) by the ground's own grid, not by matching its heights (empressWoods.ts);
//  - denDrops.test.ts once more on main as it is then, in its long form too, and lateEdits.test.ts in the long form;
//  - an edition of the map, proven with old saves; and the three switches in ONE change: `DEN_ON`, `EMPRESS_DEN_ON` (../empressDen.ts), `DEN_FIGHT_ON`.
//    The same change puts all three on the list `LATER` in ../palaceOff.test.ts (not before: its rows switch on whatever is on it).
// OWED ROWS, about the fighting, which can't be written before that: the ronin draws when one of the others falls, and at once at any blow
// that reaches him; the player who drops in from the cliff under the thousand gates; the wait outside, and the battle as it was after it.
// FROM THE CLIFF'S FENCE, (75, 266.4) and (73.2, 269.4), about 12 m over them, he looks down on all three (the far bank coder; the path round his
// tower leads past). The lead's row: (1) three shurikens and all of Ink Fire thrown at each of the three from there: nobody loses health, each throw
// is visibly turned; (2) written down: whether a throw from outside wakes the waiting ronin; none of the three leaves the ground or stands helpless
// at its edge under the fence; (3) nothing of theirs reaches him up there unwarned, the sorcerer's cast above all. The drop-in starts there too.
// BY THE RIVER AND THE EDGE (the lead): each of the three knocked in at (46, 255) is out and fighting again within 3 s, 20 of 20; the player knocked in
// is never stuck between river and battle; in 20 fights: how often the berserker is knocked over an edge, back within 3 s each time, the player's hit
// turned for that in at most 1; no rush of his is begun that would end outside the ground.
// THE BEGINNING (the lead): one member struck or assassinated before the start: the others are awake within half a second, and the first warning comes
// in the player's view; nothing of the berserker's before the player is on the ground and has had him in the picture for half a second.
import type { Battle, EnemySpawn, Level, NinjaClass } from '../../core/contract';
import { box3, yawOf, type Box3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import type { PostStretchJob } from '../ascent/journey';
import { DEN } from './den';
import { EMPRESS_WOODS } from './empressWoods';
import { feet } from './leg2';

type P2 = readonly [number, number];
/** `faces`: the point he looks at from his post */
interface Post { id: number; class: NinjaClass; at: P2; faces: P2 }

export const DEN_FIGHT_ON = { on: false };

/** where the trail comes into the clearing: its last point (`EMPRESS_WOODS.trail.line`) */
const ENTRY: P2 = [52, 237];

/** The ids and groups are FIXED: a save names its dead by id and the battle by its group. Never count them up or derive them */
export const DEN_FIGHT = {
  /** the three are one group: they share one turn, and the save keeps the victory and the well by this number */
  group: 271,
  /** by the well (4.5 m from its middle), beyond it as the player comes in: he is seen waiting there */
  ronin: { id: 2254, class: 'wanderer', at: [71, 248], faces: ENTRY } as Post,
  /** at the clearing's south edge, out of the way of the berserker's rush */
  sorcerer: { id: 2255, class: 'sorcerer', at: [66, 237], faces: ENTRY } as Post,
  /** west of the trunk, with the floor before the trail's end free for his rush, and over 6 m from every edge of the ground (the lead: one
   *  knockback and a step; at the edge the first good hit put him over it). Further north the trunk stands in his way: 0.7 m at z 252.5 */
  berserker: { id: 2256, class: 'berserker', at: [57, 248], faces: ENTRY } as Post,
  /** m: the sorcerer hovers, his chest so high over his post. For the sight rows of the test; his height in the fight is his class's */
  hover: 4.7,
  /** the single reds on the trail, each a group of his own, so that neither calls the other nor the three. Each looks back down the trail.
   *  Level ground on seeds 1-12 (under 7 degrees), over 24 m from each other and from the clearing: nobody in it hears them */
  trail: [
    { group: 272, post: { id: 2257, class: 'blade', at: [19, 201], faces: [5, 193] } as Post },
    { group: 273, post: { id: 2258, class: 'blade', at: [36.5, 218], faces: [27, 211] } as Post },
  ],
  /** s between one attack's end and the next warning: the lead's number to begin with */
  gap: 0.4,
  /** at most two on foot within 6 m of him by their own steps: the third leaves him room to dodge */
  pressing: { max: 2, within: 6 },
  /** how it begins (the lead: like the first well, which the user played and liked): nothing of theirs for 1.5 s, then for the first 5 s only one
   *  near him, and only one in his view begins anything. No `first`: whoever he sees; the ronin stands by. For a battle begun by a blow at least
   *  0.5 s must always pass before the first warning; this is more */
  opening: { quiet: 1.5, alone: 5 },
  /** how many of the others must fall before the ronin joins: the first */
  fallen: 1,
  /** the clearing: the great tree's middle and the glade's radius (15). The battle's ground is this circle, but for its strip along the river */
  circle: { at: DEN.tree.at, r: EMPRESS_WOODS.glade.r },
  /** the ground's boxes. `steps`: the circle is cut at r·√(k / steps), which puts every outer corner equally far out, at r·√(1 + 1 / steps):
   *  16.43 m with 5 (at most 16.5; 4 would give 16.8), in 9 boxes. `lap`: m each reaches under its inner neighbour, so that no gap lies
   *  between two. `under`, `over`: m below and above the ground.
   *  `west`: it begins here in the west, 3.75 m inside the circle. THE LEAD's rule: no battle stands within 2 m of water deeper than 0.9 m
   *  (`battleProblems` measures it, squarely round each box), and the river is up to 2.2 m deep here; its deep part comes to x 46.75, at the
   *  clearing's northwest to 48.5 (seeds 1-12). One straight edge, so that he can see where the fight ends */
  ground: { steps: 5, lap: 0.1, under: 5, over: 30, west: 50.75 },
  /** the reward: the well at the trunk's foot, (66.5, 248) */
  well: DEN.well.at,
  /** this step's name in the stretch's record of what was added after it */
  by: "the den's fight (leg 2)",
} as const;

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** THE BATTLE's GROUND: upright boxes that together cover the clearing's circle east of `west`: strips along x, each as deep as the circle is
 *  at the strip's inner edge. `y`: the clearing's floor */
export function denGround(y: number): Box3[] {
  const { circle: { at: [cx, cz], r }, ground: G } = DEN_FIGHT;
  // (rounded outward to the millimetre: the circle stays covered)
  const out = (v: number) => Math.ceil(v * 1000 - 1e-6) / 1000;
  const edge = (k: number) => out(r * Math.sqrt(k / G.steps));
  const half = (k: number) => out(r * Math.sqrt(1 - k / G.steps));
  const strip = (x0: number, x1: number, deep: number) => box3(r3(cx + x0), r3(y - G.under), r3(cz - deep), r3(cx + x1), r3(y + G.over), r3(cz + deep));
  const boxes = [strip(-edge(1), edge(1), half(0))];
  for (let k = 1; k < G.steps; k++) {
    const [x0, x1] = [edge(k) - G.lap, edge(k + 1)];
    boxes.push(strip(-x1, -x0, half(k)), strip(x0, x1, half(k)));
  }
  // (away from the river: what lies west of the edge goes, and a strip across it begins there)
  return boxes.filter((b) => b.max.x > G.west + G.lap).map((b) => (b.min.x < G.west ? box3(G.west, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z) : b));
}

/** THE STEP: the three, the two reds and the battle's entry, on the finished level. A post-stretch job, the last one: the ground is final
 *  there, ids given explicitly stay as they are, and nobody counts on from them. Everything it adds is made new for this level */
export const denFightAfterStretch: PostStretchJob = (level: Level, _parts, stretch) => {
  const F = DEN_FIGHT;
  const hf = new Heightfield(level.terrain);
  const on = ([x, z]: P2) => feet((a, b) => hf.height(a, b), x, z);
  const add = (p: Post, groupId: number) => {
    const spawn: EnemySpawn = {
      id: p.id,
      leg: 2,
      kind: 'ninja',
      class: p.class,
      pos: on(p.at),
      yaw: yawOf({ x: p.faces[0] - p.at[0], y: 0, z: p.faces[1] - p.at[1] }),
      groupId,
    };
    level.spawns.enemies.push(spawn);
    if (stretch) (stretch.replaced ??= []).push({ kind: 'enemy', id: p.id, by: F.by, added: true });
  };
  for (const p of [F.ronin, F.sorcerer, F.berserker]) add(p, F.group);
  for (const { group, post } of F.trail) add(post, group);

  const well = on(F.well);
  const battle: Battle = {
    groupId: F.group,
    gap: F.gap,
    pressing: { ...F.pressing },
    opening: { ...F.opening },
    ground: denGround(well.y),
    standBy: [{ id: F.ronin.id, fallen: F.fallen }],
    well,
  };
  level.battles = [...(level.battles ?? []), battle];
};
