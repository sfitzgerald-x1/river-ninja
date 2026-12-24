// THE FIRST 60 m ARCHER POST (the Snow Ascent, on the high ground north of Hunt 1): one archer (#2260) on a wooden lookout (woodenLookout.ts) that
// stands on a rock ledge at (-20, 712), and a two-blade outpost (#2261, #2262) by the snow road at (-2, 666) and (0, 668), 48 and 49 m before her.
// All three are group 274.
//
// THE ROAD COMES FROM THE EAST HERE. South of the outpost, at z 658, is the valley's cliff (northLift.ts), and Hunt 1 ends on it: nobody walks up
// from there. The lit way comes from the stone bridge by (25, 667.6) and (9, 669.2), past the blades, and turns north to the Stables shrine. So the
// blades look east along it, and `start` lies on it. Not farther east than x 22: from there on the rock face's west end (valleyRock.ts,
// (12, 684)) stands between him and her.
//
// HER HEIGHT is taken from the road, not from her own ground, which lies some 2 m lower: the deck is `overRoad` m over the blades' feet on every seed.
//
// She stands in the grove west of the stables' yard (yardGrove.ts). What of it stands against the tower, or between her and the road, goes: it is
// taken out of the grove's own record too, as if never planted, so that record still says what stands.
//
// A post-stretch job, after the valley and the grove: the solids have ids of their own, below 0, and lie beside leg 4's in the list, never at its
// end (as bridgePosts.ts). It has to run on the old ground too, without the lift and the grove (`palaceOff.test.ts` builds it so).
import type { EnemySpawn, Level, Solid } from '../../core/contract';
import { box3, yawOf, type Box3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import type { PostStretchJob } from '../ascent/journey';
import { SNOW_ROCKS } from '../snowRocks';
import { Parts } from './kit';
import { feet } from './leg2';
import { woodenLookout, type LookoutSpec } from './woodenLookout';
import { leafOverFoot, riseUnderCrown, YARD_GROVE_OF } from './yardGrove';

type P2 = readonly [number, number];

export const SNOW_POST_ON = { on: true };

/** where she stands: the middle of her tower's deck */
const AT: P2 = [-20, 712];
/** on the lit way, where he first has the blades and her tower in view */
const START = { x: 22, z: 667.9 };
const DOWN_THE_ROAD: P2 = [START.x, START.z];

export const SNOW_POST = {
  group: 274,
  tower: {
    /** the ladder is at her back as she watches the road */
    spec: { at: AT, half: 1.4, ladderSide: '-x', openSide: '+x' } as Omit<LookoutSpec, 'height'>,
    /** m: the deck's top over the higher of the two blades' feet; and at least this far over the ledge, so that he walks upright under it */
    overRoad: 5.2,
    overLedge: 3,
    /** the first solid's id; the others count down from it */
    firstId: -2800,
    /** m: nothing grows this near any piece of it */
    clear: 1.1,
    /** m: no cane this near a line from her to a blade or to `start` (a crown hangs 2.2 m out) */
    sight: 2.5,
  },
  /** THE ROCK LEDGE under the tower: `rise` over the ground at its middle; its flat top [x0, z0, x1, z1] about `at`, with room before the ladder */
  ledge: {
    rise: 2.2,
    top: [-3.2, -1.9, 1.9, 1.9] as const,
    /** lower stone against it, [x0, z0, x1, z1] and how far under its top */
    shoulders: [
      { r: [-1.7, 1.9, 1.1, 2.8] as const, down: 0.8 },
      { r: [1.9, -1.4, 2.7, 0.8] as const, down: 1.2 },
    ],
    /** THE WAY UP, from the west to the ladder's foot: slabs of uneven size, each `step` under the last (walked, no jump: the motor takes 0.4), until
     *  the snow is that near. [m along x, z0, z1], taken in turn */
    step: 0.36,
    slabs: [[0.9, -1.2, 1.5], [0.7, -1.6, 0.9], [1.1, -1, 1.3], [0.8, -1.3, 1.1]] as const,
    most: 12,
  },
  archer: {
    id: 2260,
    at: AT,
    watch: [[-2, 666], [0, 668]] as readonly P2[],
  },
  outpost: [
    // angled slightly SE ([22, 650]): still guards the open road (33 deg off), while opening a stealth blind spot along the north bank (80 deg off)
    { id: 2261, at: [-5, 662] as P2, faces: [22, 650] as P2 },
    { id: 2262, at: [0, 668] as P2, faces: [22, 650] as P2 },
  ],
  /** Starting place on the snow road, 22 and 24 m east of the blades (they see 16 m) and 61 m from her; he looks between them and her tower */
  start: { ...START, yaw: -68 },
} as const;

export interface SnowPostRecord {
  /** the solids by id, the lookout's first, then the rock's */
  ids: number[];
  deck: Box3;
  deckTop: number;
  ledgeTop: number;
  /** on the snow before the lowest slab: straight on (+x) from here he comes to the ladder */
  approach: { x: number; z: number };
  /** the grove's pieces that are not planted, by id */
  grove: number[];
}
export const SNOW_POST_OF = new WeakMap<Level, SnowPostRecord>();

const BY = 'the 60 m archer post';

type Rect = { x0: number; x1: number; z0: number; z1: number };
const toRect = (p: { x: number; z: number }, r: Rect) => Math.hypot(Math.max(r.x0 - p.x, 0, p.x - r.x1), Math.max(r.z0 - p.z, 0, p.z - r.z1));
const toLine = (p: { x: number; z: number }, [ax, az]: P2, [bx, bz]: P2) => {
  const [dx, dz] = [bx - ax, bz - az];
  const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(p.x - ax - dx * t, p.z - az - dz * t);
};

/** The ledge and its way up, into `P`. Returns its top and the place before the lowest slab. */
function rockLedge(P: Parts): { top: number; approach: { x: number; z: number } } {
  const L = SNOW_POST.ledge;
  const [cx, cz] = AT;
  const rock = (x0: number, z0: number, x1: number, z1: number, y: number, tag: string) =>
    P.solid(box3(x0, P.range(x0, z0, x1, z1).min - 0.6, z0, x1, y, z1), 'rock', { tag, group: SNOW_POST.tower.firstId }); // (one group: World Art draws it as one rock)

  const [x0, z0, x1, z1] = [cx + L.top[0], cz + L.top[1], cx + L.top[2], cz + L.top[3]];
  // (over the highest snow under it, wherever the slope is steep)
  const top = Math.max(P.hf.height(cx, cz) + L.rise, P.range(x0, z0, x1, z1).max + 0.4);
  rock(x0, z0, x1, z1, top, SNOW_ROCKS.walk);
  for (const { r, down } of L.shoulders) {
    const [a0, b0, a1, b1] = [cx + r[0], cz + r[1], cx + r[2], cz + r[3]];
    if (top - down - P.range(a0, b0, a1, b1).max >= 0.6) rock(a0, b0, a1, b1, top - down, SNOW_ROCKS.tag);
  }

  let [x, y] = [x0, top];
  for (let k = 0; k < L.most && y - P.range(x - 0.5, cz - 0.5, x, cz + 0.5).min > L.step; k++) {
    const [long, a, b] = L.slabs[k % L.slabs.length];
    y -= L.step;
    rock(x - long, cz + a, x, cz + b, y, SNOW_ROCKS.walk);
    x -= long;
  }
  return { top, approach: { x: x - 1.5, z: cz } };
}

export const snowPostAfterStretch: PostStretchJob = (level, _parts, stretch) => {
  // (without the stretch nothing, as the pond's bridge: `stretch.test.ts` counts what is added against that level)
  if (!SNOW_POST_ON.on || !stretch) return;
  const replaced = (stretch.replaced ??= []);
  const T = SNOW_POST.tower;
  const hf = new Heightfield(level.terrain);
  const h = (x: number, z: number) => hf.height(x, z);

  // THE LOOKOUT AND ITS LEDGE (its posts go down through the rock)
  const P = new Parts(level.terrain, 4, 0);
  const R = new Parts(level.terrain, 4, 0);
  const { top: ledgeTop, approach } = rockLedge(R);
  const road = Math.max(...SNOW_POST.outpost.map(({ at: [x, z] }) => h(x, z)));
  const top = Math.max(road + T.overRoad, ledgeTop + T.overLedge);
  const { deck } = woodenLookout(P, { ...T.spec, height: top - h(...AT) });
  const taken = new Set(level.solids.map((s) => s.id));
  const solids = [...P.out.solids, ...R.out.solids].map(({ key: _key, ...s }, i): Solid => ({ ...s, id: T.firstId - i, leg: 4 }));
  for (const { id } of solids) {
    if (taken.has(id)) throw new Error(`${BY}: solid id ${id} is taken`);
    replaced.push({ kind: 'solid', id, by: BY, added: true });
  }
  // (after leg 4's last, but never last of all: the palace's coping must stay that)
  let last = level.solids.length - 1;
  while (last >= 0 && level.solids[last].leg !== 4) last--;
  if (last < 0) throw new Error(`${BY}: leg 4 has no solid to lie beside`);
  level.solids.splice(Math.min(last + 1, level.solids.length - 1), 0, ...solids);

  // WHAT GROWS THERE: undergrowth and the grove's pieces round the rock, the tower and the way up; the grove's canes in her line to the road
  const G = YARD_GROVE_OF.get(level);
  const planted = (id: number) => !!G?.ids && id >= G.ids[0] && id <= G.ids[1];
  const rects: Rect[] = [
    ...solids.map(({ box: { min, max } }) => ({ x0: min.x, x1: max.x, z0: min.z, z1: max.z })),
    { x0: approach.x, x1: approach.x + 1.5, z0: approach.z - 0.5, z1: approach.z + 0.5 },
  ];
  const seen: P2[] = [...SNOW_POST.outpost.map((o) => o.at), DOWN_THE_ROAD];
  const grove = new Set<number>();
  level.decor = level.decor.filter((d) => {
    const own = planted(d.id);
    if (!own && d.kind !== 'grass' && d.kind !== 'reeds') return true;
    const inSight = own && d.kind === 'bamboo' && seen.some((to) => toLine(d.pos, AT, to) < T.sight);
    if (!inSight && rects.every((r) => toRect(d.pos, r) >= T.clear)) return true;
    if (own) grove.add(d.id);
    else replaced.push({ kind: 'decor', id: d.id, by: BY, removed: true });
    return false;
  });
  if (G && grove.size) {
    for (let i = replaced.length - 1; i >= 0; i--) if (replaced[i].kind === 'decor' && replaced[i].added && grove.has(Number(replaced[i].id))) replaced.splice(i, 1);
    const left = level.decor.filter((d) => planted(d.id));
    const count = (kind: string) => left.filter((d) => d.kind === kind).length;
    const leaves = left.filter((d) => d.kind === 'bamboo').map((d) => leafOverFoot(d.scale) - riseUnderCrown(h, d.pos.x, d.pos.z));
    YARD_GROVE_OF.set(level, { ...G, canes: count('bamboo'), under: count('grass'), rocks: count('rock'), lowestLeaf: Math.min(...leaves) });
  }
  SNOW_POST_OF.set(level, { ids: solids.map((s) => s.id), deck, deckTop: deck.max.y, ledgeTop, approach, grove: [...grove] });

  // THE THREE
  const [ax, az] = SNOW_POST.archer.at;
  const [wx, wz] = SNOW_POST.archer.watch[0];
  const archer: EnemySpawn = {
    id: SNOW_POST.archer.id,
    kind: 'ninja',
    class: 'archer',
    pos: { x: ax, y: deck.max.y, z: az },
    yaw: yawOf({ x: wx - ax, y: 0, z: wz - az }),
    groupId: SNOW_POST.group,
    leg: 4,
    watch: SNOW_POST.archer.watch.map(([x, z]) => ({ x, y: h(x, z) + 1.2, z })),
  };
  const blades: EnemySpawn[] = SNOW_POST.outpost.map(({ id, at: [x, z], faces: [fx, fz] }) => ({
    id,
    kind: 'ninja',
    class: 'blade',
    pos: feet(h, x, z),
    yaw: yawOf({ x: fx - x, y: 0, z: fz - z }),
    groupId: SNOW_POST.group,
    leg: 4,
  }));
  for (const e of [archer, ...blades]) {
    level.spawns.enemies.push(e);
    replaced.push({ kind: 'enemy', id: e.id, by: BY, added: true });
  }
};
