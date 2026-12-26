// THE FIGHT FOR THE WATCH, second version (the tower: watchV2.ts; its woods: watchV2Woods.ts; the same switch, `WATCH_V2_ON`, on by default): a camp of
// four reds on the way in, a red and an archer in each of the six lookouts, a ronin and a sorcerer on the gallery, and the heart's well between
// them. All eighteen are ONE battle (`Level.battles`): it sleeps until one of them knows of him, and the well opens when the last has fallen.
//
// THE CAMP lies in the clearing the woods leave open. Its fire burns free: tents, crates and plants stand well off it.
//
// A LOOKOUT'S TWO look down the flight that comes up to them, inward: the railing is at their backs, for whoever climbs the outside. The red keeps to
// his landing and the two flights that meet at it, the archer to her lookout and landing (`guardBox`: seen from above, height ignored).
//
// WHO KEEPS HIS PLACE (`Battle.standBy`, `watchV2StandBy`): a blow in the camp tells the whole battle of him, and without this they would all come down
// for it. Each lookout's red stands by until the player's feet are on his landing or the last 6 m of stair below it, or until he or his archer is struck;
// the top's two until his feet are on the top landing (lookout 6's) or on the gallery's floor (whoever comes over the cornice never touches that
// landing; hanging at the rim wakes nobody), or until one of them is struck. The archers and the sorcerer shoot in the far lane.
//
// THE GROUND (`watchV2Ground`): rows of boxes from the camp to the falls, each cut back in the west to where the deep river is 2 m off, which is what
// `battleProblems` asks for (mechanics/shared/battle.ts). The river is read on the finished level, so the edge is right on every seed.
//
// IDS ARE FIXED: a save names its dead by id, and the battle AND its well by the group (a well has no number of its own). Never count them up.
// Last of the Watch's jobs (leg4.ts): on the ground, the tower and the woods as they stand.
import type { BarredGate, Battle, Checkpoint, Decor, EnemySpawn, Level, NinjaClass, Solid } from '../../core/contract';
import { box3, yawOf, type Box3, type Vec3 } from '../../core/math';
import { riverSample } from '../../core/physics';
import { Heightfield } from '../../core/terrain';
import type { PostStretchJob } from '../ascent/journey';
import { heartWellPieces } from './heartWell';
import { feet } from './leg2';
import { WATCH_V2, watchV2Flights, watchV2Walk } from './watchV2';
import { WATCH_V2_ON } from './watchV2On';

type P2 = readonly [number, number];

export const WATCH_V2_FIGHT = {
  leg: 3,
  /** the battle's, and with it the well's number in the save */
  group: 245,
  /** separate battle for the sorceress and the four camp reds on the meadow before the tower */
  meadowGroup: 246,
  /** stair-foot ward ring BarredGate id (lifted once sorceress #2158 falls) */
  gateId: 25,
  /** Watch foot shrine inside the ring, NE wall beside flight 1's mouth (unused id 95) */
  shrine: { id: 95, name: 'Watch foot shrine', at: [115.5, 521.5] as P2, faces: [104.4, 523.8] as P2 },
  /** solids and decor share these numbers, no number twice */
  firstId: -4900,
  lastId: -4999,
  camp: {
    fire: { id: -4900, at: [104, 443] as P2, scale: 0.9 },
    /** drawn only, as every tent of the journey. `half`: from a tent's middle to its farthest corner, at this scale. Their open ends face the fire.
     *  `at`: where they are meant to stand; one that would touch a rock or a trunk there moves to the nearest free place, at most `nudge` m off (`tentPlace`).
     *  Free, m from its corners: `clear` to any solid, `fire` to the fire, `man` to a red's post; on ground of at most `slope` degrees */
    tents: { ids: [-4901, -4902], at: [[108.6, 447.1], [108.9, 439.2]] as P2[], scale: 0.8, half: 2.7, tag: 'bandit-tent', nudge: 3, clear: 0.1, fire: 3, man: 0.5, slope: 20 },
    /** `on`: it stands on the crate before it */
    crates: [
      { id: -4903, at: [110.2, 443] as P2, size: 1.2 },
      { id: -4904, at: [111.25, 443.3] as P2, size: 0.9 },
      { id: -4905, at: [110.2, 443] as P2, size: 0.8, on: -4903 },
    ] as { id: number; at: P2; size: number; on?: number }[],
    /** m round the fire, a tent's corners and a crate in which no low plant stays */
    bare: { fire: 3.5, tent: 0.3, crate: 0.5 },
    /** two sit at the fire; one watches the hidden trail from the ford, one its way out to the tower */
    reds: [
      { id: 2140, at: [104, 440.2] as P2, faces: [104, 443] as P2, sits: true },
      { id: 2141, at: [101.4, 444.2] as P2, faces: [104, 443] as P2, sits: true },
      { id: 2142, at: [100.6, 437.6] as P2, faces: [97, 429] as P2, sits: false },
      { id: 2143, at: [103.4, 448.6] as P2, faces: [100, 455] as P2, sits: false },
    ],
  },
  /** the lookouts, from the lowest up. m out from the landing's outer edge (`r1`), and `v` m along the stair's way: she in the lookout behind its cover,
   *  he on the landing, on the side the stair comes up and clear of the rubble on the fourth. `room`: their boxes end at the cover's inner face. `flight`: how far m up and down the stair he follows.
   *  `wakes`: m of the stair below his landing on which the player's feet make him join */
  bays: { archers: [2144, 2145, 2146, 2147, 2148, 2149], reds: [2150, 2151, 2152, 2153, 2154, 2155], archer: { out: 1.35, v: 0 }, red: { out: -1.2, v: -0.6 }, room: { out: 1.9, v: 2.0 }, flight: 6, wakes: 6 },
  /** ordinary sorceress guarding the open meadow in front of the tower (no sorceressSeason; 26 m south of tower face, 33 m north of campfire) */
  meadow: {
    sorceress: { id: 2158, at: [101.5, 490] as P2, faces: [100, 430] as P2 },
    zSplit: 498, // meadow ground z 424..498 (ends 4 m south of tower face & 16 m south of landing 1; disjoint from #2149 at z=498.45); tower ground z 498..530
  },
  /** Gallery offsets from the axis. The ronin at the well; the knights beside the two rear roof posts. */
  top: {
    ronin: { id: 2156, at: [3.5, 2] as P2 },
    knights: [{ id: 2159, at: [-4, 6.8] as P2 }, { id: 2160, at: [4, 6.8] as P2 }],
    well: { bodyId: -4906, roofId: -4907, markId: -4908 },
  },
  /** at most three blades near him, one warning among the blades and one among the bows and the sorcerer, no two hits within `sep` s */
  rules: { gap: 0.4, pressing: { max: 3, within: 6 }, sep: 1 },
  /** the battle's ground. `rows` from `z0` to `z1` (`z0`: south of the camp's clearing, so that whoever steals up to it is on the ground already); the east edge, wider from `wide` on, round the tower (the sorcerer hovers past the rim); `x0`: its west
   *  edge, or further east where the river is deep: over `deep` m of water no nearer than `off` m (the rule's 0.9 and 2, and a little) */
  ground: { z0: 424, z1: 530, rows: 15, x0: 90, x1: 116, wide: { z: 488, x1: 124 }, under: 6, over: 20, deep: 0.9, off: 2, more: 0.3, scan: 0.25, bank: 100 },
  by: "the watch's fight",
} as const;

const F = WATCH_V2_FIGHT;
const W = WATCH_V2;
const r3 = (v: number): number => Math.round(v * 1000) / 1000;

/** `u` m out from the tower's axis and `v` m along the stair's way on lookout `i`'s side (from 0: west, south, east, north, west, south) */
const side = (i: number, u: number, v: number): { x: number; z: number } => {
  const [ox, oz] = [[-1, 0], [0, -1], [1, 0], [0, 1]][i % 4];
  return { x: r3(W.x + ox * u - oz * v), z: r3(W.z + oz * u + ox * v) };
};
const sideBox = (i: number, u0: number, u1: number, v0: number, v1: number, y0: number, y1: number): Box3 => {
  const a = side(i, u0, v0), b = side(i, u1, v1);
  return box3(Math.min(a.x, b.x), y0, Math.min(a.z, b.z), Math.max(a.x, b.x), y1, Math.max(a.z, b.z));
};

export interface WatchBayPosts {
  archer: Vec3;
  red: Vec3;
  /** what both look at: the flight that comes up to them (the fallen one: the end of its walk) */
  faces: Vec3;
  /** points on that flight, for her scan */
  watch: Vec3[];
  archerBox: Box3;
  redBox: Box3;
  /** where the player's feet wake the red (`Battle.standBy.on`; there the height counts): the landing with its lookout, up to the cover's top ... */
  landingBox: Box3;
  /** ... and where hanging on the outside of the cover or under the bay's edge wakes him (`Battle.standBy.handsOn`: #972) */
  hangBox: Box3;
  /** ... and the last `bays.wakes` m of the way up to it (to the fifth: of the walk round the break) */
  stairBox: Box3;
}
/** Round the last `m` metres of a way, `pad` m to each side */
const endBox = (way: readonly Vec3[], m: number, pad: number): Box3 => {
  const pts = [way[way.length - 1]];
  for (let i = way.length - 1, left = m; i > 0 && left > 0; i--) {
    const a = way[i], b = way[i - 1], d = Math.hypot(b.x - a.x, b.z - a.z), f = d > left ? left / d : 1;
    pts.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f });
    left -= d;
  }
  const [xs, ys, zs] = [pts.map((p) => p.x), pts.map((p) => p.y), pts.map((p) => p.z)];
  return box3(r3(Math.min(...xs) - pad), r3(Math.min(...ys)), r3(Math.min(...zs) - pad), r3(Math.max(...xs) + pad), r3(Math.max(...ys)), r3(Math.max(...zs) + pad));
};
/** Who stands where in the six lookouts, from the lowest up */
export function watchV2BayPosts(): WatchBayPosts[] {
  const { bays: B } = F, flights = watchV2Flights(), half = W.landing.half;
  return W.landings.map(({ y, r1 }, i): WatchBayPosts => {
    const fallen = i === W.broken.flight, last = i === W.landings.length - 1;
    const way: Vec3[] = fallen ? watchV2Walk().steps : flights[i].line;
    const on = (part: number): Vec3 => ({ ...way[Math.round((way.length - 1) * part)] });
    const wall = last ? W.landing.lastIn : (W.drums.find((d) => y < d.top - 0.1) ?? W.drums[W.drums.length - 1]).r;
    // (nobody follows over the fallen flight, and from the last landing there is no further one)
    const down = fallen ? half : B.flight, up = last || i + 1 === W.broken.flight ? half : B.flight;
    return {
      archer: { ...side(i, r1 + B.archer.out, B.archer.v), y },
      red: { ...side(i, r1 + B.red.out, B.red.v), y },
      faces: on(0.75),
      watch: [on(0.2), on(0.75)],
      archerBox: sideBox(i, wall, r1 + B.room.out, -B.room.v, B.room.v, y - 1, y + 3),
      redBox: sideBox(i, wall, r1 + B.room.out, -down, up, y - 3, y + 4),
      landingBox: sideBox(i, wall, r1 + W.bay.deep, -half, half, y, y + W.bay.cover),
      hangBox: sideBox(i, wall, r1 + W.bay.deep + 1, -half, half, y - 2, y + W.bay.cover),
      stairBox: endBox(way, B.wakes, fallen ? W.broken.walk.disc : W.stair.disc),
    };
  });
}

/** The gallery's floor: the player's feet on it wake the top's two. Flat: `standsOn` (enemies/battle.ts) allows 0.3 m under it and 0.5 m over it, so neither
 *  the cornice's beam under the rim nor the parapet's top (0.55 m) counts */
export function watchV2GalleryBox(): Box3 {
  const { r, y } = W.gallery;
  return box3(r3(W.x - r), y, r3(W.z - r), r3(W.x + r), y, r3(W.z + r));
}

/** The lookout pairs, then the gallery. Hitting any of the three wakes the other two. */
export function watchV2StandBy(): NonNullable<Battle['standBy']> {
  const { bays: B, top: { ronin, knights } } = F, posts = watchV2BayPosts(), top = [posts[posts.length - 1].landingBox, watchV2GalleryBox()];
  const gallery = [ronin.id, ...knights.map(k => k.id)];
  return [
    ...posts.map((q, i) => ({ id: B.reds[i], on: [q.landingBox, q.stairBox], handsOn: [q.hangBox], also: [B.archers[i]] })),
    ...posts.slice(1).map((q, i) => ({ id: B.archers[i + 1], on: [q.landingBox, q.stairBox], handsOn: [q.hangBox], also: [B.reds[i + 1]] })),
    ...gallery.map(id => ({ id, on: top, also: gallery.filter(other => other !== id) })),
  ];
}

function watchV2GroundRange(level: Pick<Level, 'terrain' | 'rivers' | 'zones'>, zMin: number, zMax: number, rows: number, yTop: number): Box3[] {
  const G = F.ground, hf = new Heightfield(level.terrain), deepAt = (x: number, z: number): boolean =>
    level.rivers.some((r) => {
      const s = riverSample(r, x, z);
      return !!s && s.dist <= s.halfWidth && s.surfaceY - hf.height(x, z) > G.deep;
    });
  const edge = (k: number): number => r3(zMin + ((zMax - zMin) * k) / rows);
  return Array.from({ length: rows }, (_, k): Box3 => {
    const [z0, z1] = [edge(k), edge(k + 1)];
    const x1 = z1 > G.wide.z ? G.wide.x1 : G.x1;
    let x0: number = G.x0;
    const [from, to] = [z0 - G.off, z1 + G.off];
    for (let z = from; z <= to + 1e-9; z += G.scan)
      for (let x: number = G.bank; x > x0 - G.off - G.more; x -= G.scan) if (deepAt(x, z)) { x0 = r3(x + G.off + G.more); break; }
    for (const { kind, box: q, returnOnly } of level.zones)
      if (kind === 'deepWater' && !returnOnly && q.min.z <= to && q.max.z >= from && q.min.x < G.bank && q.max.x > x0 - G.off) x0 = r3(q.max.x + G.off + G.more);
    return box3(x0, W.ground - G.under, z0, x1, yTop, z1);
  });
}
/** Meadow battle ground (z 424..498, river excluded, ends 6 m south of tower face & 18 m south of landing 1). */
export function watchV2MeadowGround(level: Pick<Level, 'terrain' | 'rivers' | 'zones'>): Box3[] {
  return watchV2GroundRange(level, F.ground.z0, F.meadow.zSplit, 10, W.ground + 18);
}
/** Tower battle ground (z 498..530, river excluded). */
export function watchV2Ground(level: Pick<Level, 'terrain' | 'rivers' | 'zones'>): Box3[] {
  return watchV2GroundRange(level, F.meadow.zSplit, F.ground.z1, 5, W.gallery.y + F.ground.over);
}
/** Stepped-octagon ward ring (BarredGate #25, look='peonyWard', openFrom=95, centre (108, 514), apothem r = 14.8 m, y = 49.9..68.5 m, slideTop: true):
 *  4 straight cardinal panels + 4 x 6 overlapping diagonal steps = 28 boxes (outer face <= 0.50 m from exact octagon, 0 gaps). */
export const WATCH_V2_WARD = { x: W.x, z: W.z, apothem: 14.8, y0: W.foot, y1: 68.5, diagSteps: 6, diagHalf: 0.72 } as const;
export function watchV2StairGate(): BarredGate {
  const { x: cx, z: cz, apothem: R, y0, y1, diagSteps: N, diagHalf: h } = WATCH_V2_WARD;
  const halfSide = R * Math.tan(Math.PI / 8);
  const t = 0.3;
  const bars: Box3[] = [
    box3(r3(cx - halfSide - 0.25), y0, r3(cz - R), r3(cx + halfSide + 0.25), y1, r3(cz - R + 2 * t)),
    box3(r3(cx - halfSide - 0.25), y0, r3(cz + R - 2 * t), r3(cx + halfSide + 0.25), y1, r3(cz + R)),
    box3(r3(cx - R), y0, r3(cz - halfSide - 0.25), r3(cx - R + 2 * t), y1, r3(cz + halfSide + 0.25)),
    box3(r3(cx + R - 2 * t), y0, r3(cz - halfSide - 0.25), r3(cx + R), y1, r3(cz + halfSide + 0.25)),
  ];
  const span = R - halfSide - 0.25;
  const inShift = 0.70 * Math.SQRT1_2;
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      for (let i = 0; i < N; i++) {
        const u = (i + 0.5) / N;
        const bx = cx + sx * (halfSide + 0.25 + u * span - inShift);
        const bz = cz + sz * (R - u * span - inShift);
        bars.push(box3(r3(bx - h), y0, r3(bz - h), r3(bx + h), y1, r3(bz + h)));
      }
    }
  }
  return {
    id: F.gateId,
    groups: [F.meadowGroup],
    keepers: true,
    only: [F.meadow.sorceress.id],
    openFrom: F.shrine.id,
    look: 'peonyWard',
    court: box3(88, W.ground - 1.5, F.ground.z0, F.ground.wide.x1, W.ground + 14, F.meadow.zSplit),
    bar: bars,
  };
}

export const watchV2FightAfterStretch: PostStretchJob = (level, _parts, stretch) => {
  // (its place is the stretched valley's, as the tower's)
  if (!WATCH_V2_ON.on || !stretch) return;
  const replaced = (stretch.replaced ??= []);
  const hf = new Heightfield(level.terrain);
  const h = (x: number, z: number): number => hf.height(x, z);
  const { bays: B, top: O, leg } = F;
  const toward = (a: { x: number; z: number }, b: { x: number; z: number }): number => r3(yawOf({ x: b.x - a.x, y: 0, z: b.z - a.z }));
  const solids: Solid[] = [], decor: Decor[] = [], enemies: EnemySpawn[] = [];

  // 1. OPEN MEADOW (camp fire, tents, crates & reds 2140-2143 removed per Captain 3b92bfad — sorceress #2158 alone guards the Watch).

  // 2. THE WELL on the gallery, inside the low stone ring the tower has there; its open side to the way in from the last landing
  const well: Vec3 = { x: W.x, y: W.gallery.y, z: W.z };
  const pieces = heartWellPieces([well.x, well.z], r3(Math.PI), well.y);
  pieces.solids.forEach((s, i) => solids.push({ ...s, id: [O.well.bodyId, O.well.roofId][i], leg }));
  decor.push({ ...pieces.mark, id: O.well.markId, leg });

  // 3. One in the meadow, twelve on the stairs and three on the gallery.
  const add = (id: number, cls: NinjaClass, pos: Vec3, to: { x: number; z: number }, more: Partial<EnemySpawn> = {}, groupId: number = F.group): void =>
    void enemies.push({ id, leg, kind: 'ninja', class: cls, pos, yaw: toward(pos, to), groupId, ...more });
  add(F.meadow.sorceress.id, 'sorceress', feet(h, F.meadow.sorceress.at[0], F.meadow.sorceress.at[1]), { x: F.meadow.sorceress.faces[0], z: F.meadow.sorceress.faces[1] }, { sorceressTune: { first: 3.0, stallClock: true } }, F.meadowGroup);
  const posts = watchV2BayPosts();
  posts.forEach((q, i) => add(B.archers[i], 'archer', q.archer, q.faces, { watch: q.watch, guardBox: q.archerBox, tightFriendArc: true }));
  posts.forEach((q, i) => add(B.reds[i], 'blade', q.red, q.faces, { guardBox: q.redBox }));
  /** where he comes onto the gallery: from the last landing, in the south */
  const entry = { x: W.x, z: W.z - W.gallery.r };
  add(O.ronin.id, 'wanderer', { x: W.x + O.ronin.at[0], y: W.gallery.y, z: W.z + O.ronin.at[1] }, entry);

  for (const k of O.knights) add(k.id, 'heavy', { x: W.x + k.at[0], y: W.gallery.y, z: W.z + k.at[1] }, entry);

  // 4. TWO DISJOINT BATTLES (meadow 246 and tower 245)
  const meadowBattle: Battle = {
    groupId: F.meadowGroup,
    gap: F.rules.gap,
    pressing: { ...F.rules.pressing },
    lanes: { far: [F.meadow.sorceress.id], sep: F.rules.sep },
    ground: watchV2MeadowGround(level),
  };
  const battle: Battle = {
    groupId: F.group,
    gap: F.rules.gap,
    pressing: { ...F.rules.pressing },
    lanes: { far: [...B.archers], sep: F.rules.sep },
    ground: watchV2Ground(level),
    standBy: watchV2StandBy(),
    wandererLeaps: { id: O.ronin.id, marks: [{ low: { x: 106.2, y: 68.5, z: 523.4 }, high: { x: 97.8, y: 73.0, z: 515.5 } }] },
    well,
  };

  // 5. INTO THE LEVEL, where nobody has these numbers yet
  const taken = (what: string, id: number): never => { throw new Error(`the watch's fight: ${what} ${id} is taken or out of its range`); };
  const idsOf = (l: readonly { id: number }[]): Set<number> => new Set(l.map((q) => q.id));
  const [solidIds, decorIds, enemyIds] = [idsOf(level.solids), idsOf(level.decor), idsOf(level.spawns.enemies)];
  for (const { id } of [...solids, ...decor]) if (id > F.firstId || id < F.lastId || solidIds.has(id) || decorIds.has(id)) taken('id', id);
  for (const { id } of enemies) if (enemyIds.has(id)) taken('enemy', id);
  for (const g of [F.group, F.meadowGroup]) if (level.spawns.enemies.some((e) => e.groupId === g) || level.battles?.some((b) => b.groupId === g)) taken('group', g);
  level.decor = [...level.decor, ...decor];
  // (before the level's last solid, which stays the last)
  level.solids.splice(Math.max(0, level.solids.length - 1), 0, ...solids);
  level.spawns.enemies.push(...enemies);
  const shPos = feet(h, F.shrine.at[0], F.shrine.at[1]);
  const shrine95: Checkpoint = {
    id: F.shrine.id,
    name: F.shrine.name,
    shrine: true,
    pos: shPos,
    yaw: toward(shPos, { x: F.shrine.faces[0], z: F.shrine.faces[1] }),
  };
  // Insert shrine #95 in route order right before #93 ("The Hollow Ronin's fall") so BarredGate.openFrom=95 opens gate #25 for all saves at #95 or beyond!
  const before93 = level.checkpoints.findIndex((c) => c.id === 93);
  level.checkpoints = before93 >= 0
    ? [...level.checkpoints.slice(0, before93), shrine95, ...level.checkpoints.slice(before93)]
    : [...level.checkpoints, shrine95];
  level.battles = [...(level.battles ?? []), meadowBattle, battle];
  level.barredGates = [...(level.barredGates ?? []), watchV2StairGate()];
  const record = (kind: 'solid' | 'decor' | 'enemy', list: readonly { id: number }[]): void => void replaced.push(...list.map(({ id }) => ({ kind, id, by: F.by, added: true })));
  record('solid', solids);
  record('decor', decor);
  record('enemy', enemies);
};
