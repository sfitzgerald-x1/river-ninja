// THE FIRST 60 m ARCHER POST (meadow C, north of the hamlet's north road; Captain e571c576, on a tower: 44eb34ab, 00af1056):
// one archer (#2260) on a wooden lookout (woodenLookout.ts) at (-21, 162.5), with a two-blade outpost (#2261, #2262) 48 – 50 m ahead of her at
// (24, 146) and (26, 146), all in group 274. The blades stand 31 m from every enemy of every other group (hamlet 202, heavy 203).
//
// WHY 3.0 m AND NO HIGHER: the Spur shrine (-26, 190) lies on the shelf north of her, and from a higher deck she sees it over the shelf's edge
// (y 29.4 … 29.7). On seeds 1–3 no free place within 6 m of (-20, 162) takes a 4 m deck. Here, with her eye at 1.55 m, the first sight of the
// shrine comes above 3.2 m. The place is 1.1 m from the one asked for: it hides her from the shrine better than (-20, 162) does.
//
// In the snowy valley, Hunt 1 (L.hunts[0], x -65.5..116, z 562..658) covers 100% of the snow road and leaves no place outside hunt grounds with
// 20 m open beyond 40 m. Meadow C is outside every hunt ground. Her `watch` points on the road keep her to her post.
//
// A post-stretch job: the tower's solids have ids of their own, below 0, and lie beside leg 2's in the list, not at its end (as bridgePosts.ts).
import type { EnemySpawn, Level, Solid } from '../../core/contract';
import { yawOf, type Box3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import type { PostStretchJob } from '../ascent/journey';
import { Parts } from './kit';
import { feet } from './leg2';
import { woodenLookout, type LookoutSpec } from './woodenLookout';

type P2 = readonly [number, number];

export const SNOW_POST_ON = { on: true };

/** where she stands: the middle of her tower's deck */
const AT: P2 = [-21, 162.5];

export const SNOW_POST = {
  group: 274,
  tower: {
    /** the ladder is at her back as she watches the road; the open side is the one she shoots over */
    spec: { at: AT, half: 1.4, height: 3, ladderSide: '-x', openSide: '+x' } as LookoutSpec,
    /** the first solid's id; the others count down from it */
    firstId: -2800,
    /** m: no undergrowth this near the deck's edge, so the ladder's foot is free */
    clear: 0.9,
  },
  archer: {
    id: 2260,
    at: AT,
    watch: [[24, 146], [26, 146]] as readonly P2[],
  },
  outpost: [
    { id: 2261, at: [24, 146] as P2, faces: [35.5, 120] as P2 },
    { id: 2262, at: [26, 146] as P2, faces: [35.5, 120] as P2 },
  ],
  /** Starting place on the north road 28.4 m before the outpost (quiet for 20 s once hamlet group 202 is cleared). */
  start: { x: 35.5, z: 120, yaw: -22 },
} as const;

/** what was built: the tower's solids by id, its deck and the deck's top */
export const SNOW_POST_OF = new WeakMap<Level, { ids: number[]; deck: Box3; deckTop: number }>();

const BY = 'the 60 m archer post';

export const snowPostAfterStretch: PostStretchJob = (level, _parts, stretch) => {
  // (without the stretch nothing, as the pond's bridge: `stretch.test.ts` counts what is added against that level)
  if (!SNOW_POST_ON.on || !stretch) return;
  const replaced = (stretch.replaced ??= []);
  const T = SNOW_POST.tower;

  // THE TOWER
  const P = new Parts(level.terrain, 2, 0);
  const { deck } = woodenLookout(P, T.spec);
  const taken = new Set(level.solids.map((s) => s.id));
  const solids = P.out.solids.map(({ key: _key, ...s }, i): Solid => ({ ...s, id: T.firstId - i, leg: 2 }));
  for (const { id } of solids) {
    if (taken.has(id)) throw new Error(`${BY}: solid id ${id} is taken`);
    replaced.push({ kind: 'solid', id, by: BY, added: true });
  }
  let last = level.solids.length - 1;
  while (last >= 0 && level.solids[last].leg !== 2) last--;
  if (last < 0) throw new Error(`${BY}: leg 2 has no solid to lie beside`);
  level.solids.splice(last + 1, 0, ...solids);
  SNOW_POST_OF.set(level, { ids: solids.map((s) => s.id), deck, deckTop: deck.max.y });

  // (its undergrowth: no other decor changes its id)
  const reach = T.spec.half + T.clear;
  const [cx, cz] = T.spec.at;
  level.decor = level.decor.filter((d) => {
    if ((d.kind !== 'grass' && d.kind !== 'reeds') || Math.abs(d.pos.x - cx) > reach || Math.abs(d.pos.z - cz) > reach) return true;
    replaced.push({ kind: 'decor', id: d.id, by: BY, removed: true });
    return false;
  });

  // THE THREE
  const hf = new Heightfield(level.terrain);
  const h = (x: number, z: number) => hf.height(x, z);
  const [ax, az] = SNOW_POST.archer.at;
  const [wx, wz] = SNOW_POST.archer.watch[0];
  const archer: EnemySpawn = {
    id: SNOW_POST.archer.id,
    kind: 'ninja',
    class: 'archer',
    pos: { x: ax, y: deck.max.y, z: az },
    yaw: yawOf({ x: wx - ax, y: 0, z: wz - az }),
    groupId: SNOW_POST.group,
    leg: 2,
    watch: SNOW_POST.archer.watch.map(([x, z]) => ({ x, y: h(x, z) + 1.2, z })),
  };
  const blades: EnemySpawn[] = SNOW_POST.outpost.map(({ id, at: [x, z], faces: [fx, fz] }) => ({
    id,
    kind: 'ninja',
    class: 'blade',
    pos: feet(h, x, z),
    yaw: yawOf({ x: fx - x, y: 0, z: fz - z }),
    groupId: SNOW_POST.group,
    leg: 2,
  }));
  for (const e of [archer, ...blades]) {
    level.spawns.enemies.push(e);
    replaced.push({ kind: 'enemy', id: e.id, by: BY, added: true });
  }
};
