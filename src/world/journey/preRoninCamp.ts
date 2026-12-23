// THE CAMP BEFORE THE RONIN on the left path (the user, 2026-12-23, after playing the autumn keepers: "there should be more enemies before
// the ronin, at least a camp"). Cast and posts are the Mechanics Lead's: four reds, one group (the far bank's 234): the sentry 2108 on his
// beat, two resting at the fire, one with his back to the way the player comes, to be assassinated. Nobody follows him to the ronin (`guardBox`).
//
// THE FIRE STANDS FREE (the user: no fires against walls): 3 m and more from every tent, crate, trunk and shrub, and its light is seen from the crossing.
// WHERE IT STANDS: the ruling's fire was (75, 307), but the river is 10 m wide here, its middle at x 69.6: that is 10 cm from the water, and 2123's and
// 2125's posts, a tent and the cover lay in it. So the fire, those round it and the cover stand `EAST` m further from the river, in the ruling's
// own arrangement. The sentry's beat was dry and is as ruled (from the ruling's fire it would have run through 2124).
import type { EnemySpawn, Level, Solid, Zone } from '../../core/contract';
import { box3, yawOf, type Box3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import type { PostStretchJob } from '../ascent/journey';
import { Parts } from './kit';
import { feet } from './leg2';
import type { JourneyCtx, LegStructures } from './types';

type XZ = readonly [number, number];
/** on or off (one feature: off, the journey is as before it) */
export const PRE_RONIN_CAMP_ON = { on: true };

/** m: how far the camp stands east of the ruling's numbers */
const EAST = 4;

/** The ids are FIXED: a save names its dead by them. Never count them up or derive them */
export const PRE_RONIN_CAMP = {
  group: 234,
  fire: [75 + EAST, 307] as XZ,
  /** all four keep to it (as ruled): 24 m from the ronin's ground, 48 m from the fork */
  guardBox: { x0: 68, z0: 302, x1: 82, z1: 312 },
  /** the far bank's own red (farBank.ts), who walks between these two points (on the flat clearing east of the riverbank slope) */
  sentry: { id: 2108, beat: [[79.4, 303], [81.5, 311]] as readonly [XZ, XZ] },
  /** resting, facing the fire */
  resting: [{ id: 2123, at: [73.8 + EAST, 307] as XZ }, { id: 2124, at: [76.2 + EAST, 307] as XZ }],
  /** behind the crates, looking away from the crossing */
  alone: { id: 2125, at: [77.8, 304.5] as XZ, looks: [1, 1] as XZ },
  /** drawn only, as every tent of this kind; the open end to the fire. `half`: as drawn at scale 1, across and along the ridge */
  tents: { at: [[83, 309.4], [79.2, 313.6]] as readonly XZ[], scale: 0.6, half: [2.4, 2.7] as XZ },
  /** the low cover: x, z, size */
  crates: [[77.2, 303.1, 1.1], [78.3, 302.9, 0.9]] as readonly (readonly [number, number, number])[],
  /** m round the fire: no tree, shrub, undergrowth or loose boulder */
  clear: 9,
  /** the fire is seen along these lines: from the fork (no tree), and from the river's near bank (no reeds either). `half`: m to either side */
  views: [{ from: [22, 286] as XZ, half: 0.5, undergrowth: false }, { from: [57, 296] as XZ, half: 1, undergrowth: true }],
  /** no slow growth here (farBank.ts lays it over the whole bank: in it he is hidden and cannot sprint, and the reds are slowed) */
  open: { x0: 72.5, z0: 300.5, x1: 84.5, z1: 313 },
  /** ids below 0, as the bridge posts' (bridgePosts.ts): the crates' and the cut growth's, counting down. No other id moves */
  ids: { crate: -2340, growth: -2400 },
  /** the tag of the growth's new pieces: 'far-bank' stays with the boxes the far bank numbered */
  growthTag: 'far-bank-camp',
} as const;

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** The camp's clearing, its fire and its tents */
export function journeyPreRoninCamp(ctx: JourneyCtx): LegStructures {
  const C = PRE_RONIN_CAMP;
  const P = new Parts(ctx.terrain, 3, 0);
  const [fx, fz] = C.fire;
  // (none of these clears takes a zone: it would take the far bank's large boxes whole. `openGrowth` cuts them)
  for (let z = -C.clear; z < C.clear; z++) {
    const half = Math.sqrt(C.clear ** 2 - Math.min(Math.abs(z), Math.abs(z + 1)) ** 2);
    P.clear(fx - half, fz + z, fx + half, fz + z + 1, { trees: true, undergrowth: true, zones: false, rocks: true });
  }
  for (const { from: [x0, z0], half, undergrowth } of C.views) {
    const steps = Math.ceil(Math.hypot(fx - x0, fz - z0) / 0.5);
    for (let i = 0; i <= steps; i++) {
      const [x, z] = [x0 + ((fx - x0) * i) / steps, z0 + ((fz - z0) * i) / steps];
      P.clear(x - half, z - half, x + half, z + half, { trees: true, undergrowth, zones: false });
    }
  }
  P.decor('campfire', fx, fz, { scale: 1 });
  for (const [x, z] of C.tents.at) P.decor('house', x, z, { yaw: yawOf({ x: fx - x, y: 0, z: fz - z }), scale: C.tents.scale, tag: 'bandit-tent' });
  return P.out;
}

const holds = (a: Box3, b: Box3) => (['x', 'y', 'z'] as const).every((k) => a.min[k] <= b.min[k] && a.max[k] >= b.max[k]);
const area = (b: Box3) => (b.max.x - b.min.x) * (b.max.z - b.min.z);

/** The far bank's slow boxes with the camp's ground cut out: of each, what lies on each of its four sides, whole along that side, so the
 *  pieces overlap and no seam opens. The largest keeps the box's id and place; a further one is left out where another box holds it */
function openGrowth(level: Level): void {
  const { open: H, ids, growthTag } = PRE_RONIN_CAMP;
  const rest: Zone[] = [];
  const zones = level.zones.flatMap((q): Zone[] => {
    const { min: a, max: b } = q.box;
    if (!q.dense || q.tag !== 'far-bank' || a.x >= H.x1 || b.x <= H.x0 || a.z >= H.z1 || b.z <= H.z0) return [q];
    const pieces = [
      box3(a.x, a.y, a.z, H.x0, b.y, b.z),
      box3(H.x1, a.y, a.z, b.x, b.y, b.z),
      box3(a.x, a.y, a.z, b.x, b.y, H.z0),
      box3(a.x, a.y, H.z1, b.x, b.y, b.z),
    ].filter((p) => p.max.x > p.min.x && p.max.z > p.min.z).sort((p, r) => area(r) - area(p));
    if (!pieces.length) return [];
    rest.push(...pieces.slice(1).map((box) => ({ ...q, box, tag: growthTag })));
    return [{ ...q, box: pieces[0] }];
  });
  let id: number = ids.growth;
  for (const q of rest.sort((p, r) => area(r.box) - area(p.box))) if (!zones.some((o) => o.dense && holds(o.box, q.box))) zones.push({ ...q, id: id-- });
  level.zones = zones;
}

/** The four, their cover and the growth's opening, on the finished level. All of it stands south of the stretch's first cut, the same with
 *  the longer valley and without: so the stretch's record names none of it (as bossExits.ts) */
export const preRoninCampAfterStretch: PostStretchJob = (level) => {
  const C = PRE_RONIN_CAMP;
  const hf = new Heightfield(level.terrain);
  const th = (x: number, z: number) => hf.height(x, z);
  const on = ([x, z]: XZ) => feet(th, x, z);
  const toward = ([x, z]: XZ, [tx, tz]: XZ) => yawOf({ x: tx - x, y: 0, z: tz - z });
  openGrowth(level);

  const crates = C.crates.map(([x, z, size], i): Solid => {
    const h = size / 2;
    const base = Math.min(...[-h, 0, h].flatMap((dx) => [-h, 0, h].map((dz) => th(x + dx, z + dz)))) - 0.1;
    return { id: C.ids.crate - i, leg: 3, box: box3(r3(x - h), r3(base), r3(z - h), r3(x + h), r3(base + size), r3(z + h)), material: 'wood', tag: 'crate' };
  });
  for (const q of crates) if (level.solids.some((s) => s.id === q.id)) throw new Error(`the camp before the ronin: solid id ${q.id} is taken`);
  // (with leg 3's, not at the list's end: the palace's coping stays the level's last solid)
  level.solids.splice(level.solids.map((s) => s.leg).lastIndexOf(3) + 1, 0, ...crates);

  // (y is ignored by the rule; the box holds the ground. A new one for each: a later step may move a level's boxes in place)
  const G = C.guardBox;
  const ys: number[] = [];
  for (let x = G.x0; x <= G.x1; x++) for (let z = G.z0; z <= G.z1; z++) ys.push(th(x, z));
  const guardBox = () => box3(G.x0, r3(Math.min(...ys) - 1), G.z0, G.x1, r3(Math.max(...ys) + 4), G.z1);
  const [from, to] = C.sentry.beat;
  // (without the far bank there is no 2108)
  level.spawns.enemies = level.spawns.enemies.map((e) => (e.id === C.sentry.id ? { ...e, pos: on(from), yaw: toward(from, to), patrol: [on(from), on(to)], guardBox: guardBox() } : e));
  const add = (id: number, at: XZ, yaw: number, extra: Pick<EnemySpawn, 'rest'> = {}) => {
    if (level.spawns.enemies.some((e) => e.id === id)) throw new Error(`the camp before the ronin: enemy id ${id} is taken`);
    level.spawns.enemies.push({ id, leg: 3, kind: 'ninja', class: 'blade', groupId: C.group, pos: on(at), yaw, guardBox: guardBox(), ...extra });
  };
  for (const { id, at } of C.resting) add(id, at, toward(at, C.fire), { rest: 'sit' });
  add(C.alone.id, C.alone.at, yawOf({ x: C.alone.looks[0], y: 0, z: C.alone.looks[1] }));
};
