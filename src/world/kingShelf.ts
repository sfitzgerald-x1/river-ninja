// THE SHELF BY THE BANDIT KING's SEAL, CLOSED AT ITS EDGE (the captain and the lead, 2026-12-22; journey only). North of his fort and west of
// the temple stairs one shelf, 14 – 27 m high, runs from the valley's side to behind the fort, and the road past his seal comes up onto
// it at its own level: whoever gets up there anywhere has walked round the first boss. Its edge stood 0.4 – 5.9 m over the highest
// place he gets to within 40 m, on every seed; by the fort's parapet the movement audit's real player was 0.69 m short.
//
// A CREST OF ROCK one grid step BEHIND the shelf's own rim, on both sides of the temple stairs. The rim and the ground at its foot stay; the
// step up from it is 60° and more, so whoever lands there comes off OUTWARDS, never onto the shelf. It finds the rim itself: that
// wanders by up to 4 m from seed to seed. A crest is level on its very line: slide-off STONES (`Solid.slideTop`) lie along it, and
// one in each hollow before it where he could still stand.
// Its outline is broken on purpose (`corner`, `back`, `heads`), and it is nowhere higher than the rule and its heads make it.
//  THE WEST SIDE is the only lock on seeds 4 and 5 (the arena audit: up from (-76.5, 14.8, -148.5), 26.5 m across and 2 m up, and then on foot
//  round the seal). ≥ 9.5 m over everything he reaches within 40 m (Phase comes with the third boss: the 40 m rule binds). ITS ENDS: in the west
//  it runs into the hillside, 26 m and rising to 50; in the east it goes on along the rock beside the temple stairs to z -98 (that stood 8.0 m
//  over the fort's merlons, the shelf right behind it). NO SECOND LOCK stands behind it (the lead): whoever stood on top with his jump and
//  dash left would be over. If this shelf is ever shaped again for another reason: THE NECK, x -48, z -96 … -84, 12 m wide at 14 – 15 m,
//  is where one wall would part it from the ground past the seal.
//  THE EAST SIDE, from the stairs' east pillar round behind the fort: ≥ 9.5 m over the fort's tops, in its south over the TOWER (16.0; he gets up
//  there), further north over a stair block (14.0).
//
// THE GROUND is a LATE edit (`deferLateTerrain`): after every scatter, before anything of the journey's is built, so all that is placed
// later stands on the finished ground. THE STONES come after everything (`ascent/afterLate.ts`): fresh ids, so none moves.
import { type Level, MAX_WALK_SLOPE_DEG, type Solid } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { addAfterLate } from './ascent/afterLate';
import type { LevelBuilder } from './builder';

export const KING_SHELF_ON = { on: true };
export const KING_SHELF = {
  /** each side: its switch and where its crest may stand; `pad`: the rim is looked for so far past the box; `heads`: rock heads [x, z, up, r], `up` m
   *  over what the rule needs, gone `r` m from their middle (a z of null: a head on that column of the crest) */
  // (ON since 2026-12-22 19:48: the wall across the valley keeps people from the maze out, but the first heart in the camp woods, (-53, -134), brings those
  // who came through the gate right under this stretch of the shelf)
  west: { on: true, x0: -104, x1: -44, z0: -130, z1: -98, pad: [2, 0], heads: [[-100, null, 3, 6], [-82, null, 5, 6], [-66, null, 4, 5], [-51, null, 2, 3]] },
  east: { on: true, x0: -34, x1: -8, z0: -108, z1: -78, pad: [0, 2], heads: [[-32, -100, 4.2, 5], [-17, -80, 2.5, 5]] },
  /** where the wall across the valley runs into the shelf (the sakura coder's: x 24, z -84 … -58, top 16.25). A body that touches its slide-off top keeps its
   *  double jump (3.83 m), so the shelf's edge within 10 m of it stands 5 m over it (the lead): `lip`, a hand higher ground on the shelf itself,
   *  no rock. `crest`: a crest there instead, `least` high, only if somebody gets up from the wall after all */
  north: { on: true, crest: false, x0: 2, x1: 38, z0: -70, z1: -50, pad: [2, 2], least: 23.65, heads: [[8, null, 1.8, 5], [27, null, 1.4, 4]], lip: { x: 24, z: -58, r: 12, y: 21.4 } },
  /** THE OUTLINE (the captain: from inside the fort one long straight lip stood over the red sun, "like a second wall"): the shelf's edge is broken before
   *  the crest is laid. East: its corner towards the fort goes, everything on the fort's side of the line a – b: the sun stands over that gap from
   *  the breach (-14, 11, -126), and the crest is out of the tower's reach. West: three steps back, [x0, x1, rows] behind the rim */
  corner: { a: [-30, -104], b: [-15, -80], foot: 7 },
  back: [[-94, -88, 2], [-76, -72, 1], [-60, -56, 2]],
  /** HOW HIGH: `over` m over the highest place within `near` m he can jump from: the fort's own tops [x0, z0, x1, z1, y] (he gets onto the tower), and in the
   *  west any place on the hillside before it where he can stand (every metre), up to `hill`; a hand more. */
  over: 9.6,
  hand: 0.25,
  near: 40,
  tops: [[10, -124, 16, -118, 16], [-24.6, -160, -23, -118, 13.8], [7.6, -120, 10, -118.6, 14], [-18, -118.6, 10, -118, 13]],
  hill: { x0: -112, x1: -40, z0: -166, y0: 9, y1: 16.4 },
  /** its least rise over the rim before it (60° in one 2 m step) */
  step: 3.4,
  /** what is shelf, what is low ground */
  shelf: 15,
  low: 12.5,
  /** the temple stairs: low ground too, but walled in by the pillars: on the east side no rim over them is counted */
  stairs: { x0: -44, x1: -35 },
  stone: { half: 0.725, over: 0.4, tag: 'king-shelf-cap' },
};
export type KingSide = 'west' | 'east' | 'north';
export type KingShelfRecord = { crest: [number, number][]; rim: [number, number][]; edited: number[]; cut: number[] };
type Sides<T> = Record<KingSide, T>;
/** by the terrain's heights while the level is built, by the level once its stones are laid */
const BY_GROUND = new WeakMap<ArrayLike<number>, Sides<KingShelfRecord>>();
export const KING_SHELF_OF = new WeakMap<Level, Sides<KingShelfRecord & { caps: number[]; hollows: number }>>();
type Grid = { heights: { [i: number]: number; length: number }; originX: number; originZ: number; cellSize: number; cols: number; rows: number };

export function shapeKingShelf(t: Grid, side: KingSide): KingShelfRecord {
  const K = KING_SHELF;
  const E = K[side];
  const cs = t.cellSize;
  const H = t.heights;
  const at = (x: number, z: number) => Math.round((z - t.originZ) / cs) * t.cols + Math.round((x - t.originX) / cs);
  const was = (x: number, z: number) => base[at(x, z)];
  let base = Float64Array.from(H as ArrayLike<number>);
  if (!E.on) return { crest: [], rim: [], edited: [], cut: [] };
  const cut: number[] = [];
  const lower = (x: number, z: number, y: number) => {
    const i = at(x, z);
    if (base[i] > y + 0.01) (H[i] = y), cut.push(i);
  };
  const rough = (x: number, z: number) => 0.5 + 0.5 * Math.sin(x * 0.71 + z * 0.37 + 1.3) * Math.sin(z * 0.53 - x * 0.29 + 0.4);
  if (side === 'east') {
    const { a, b, foot } = K.corner;
    for (let z = E.z0; z < b[1]; z += cs)
      for (let x = E.x0; x <= E.x1; x += cs) if (was(x, z) > K.low && (b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0]) < 0) lower(x, z, foot + 0.1 * Math.max(0, z - a[1]) + 0.6 * rough(x, z));
  } else if (side === 'west')
    for (const [x0, x1, rows] of K.back)
      for (let x = x0; x <= x1; x += cs) {
        // (the column's rim: its first shelf vertex behind the low ground)
        let z = E.z0;
        while (z <= E.z1 && !(was(x, z) >= K.shelf && was(x, z - cs) < K.low)) z += cs;
        if (z <= E.z1) for (let k = 0; k < rows; k++) lower(x, z + k * cs, was(x, z - cs) + 0.3);
      }
  base = Float64Array.from(H as ArrayLike<number>);
  if (side === 'north' && !K.north.crest) {
    const L = K.north.lip;
    const edited: number[] = [];
    for (let z = E.z0; z <= L.z + L.r; z += cs)
      for (let x = L.x - L.r; x <= L.x + L.r; x += cs) {
        const y = L.y + 0.2 * rough(x, z);
        if (Math.hypot(x - L.x, Math.max(0, z - L.z)) > L.r || was(x, z) < K.shelf || was(x, z) >= L.y) continue;
        const i = at(x, z);
        (H[i] = y), edited.push(i);
      }
    return { crest: [], rim: [], edited, cut };
  }
  const outside = (x: number, z: number) => was(x, z) < K.low && !(side === 'east' && x >= K.stairs.x0 && x <= K.stairs.x1);
  const N: [number, number][] = [[-cs, -cs], [0, -cs], [cs, -cs], [-cs, 0], [cs, 0], [-cs, cs], [0, cs], [cs, cs]];
  const rim: [number, number][] = [];
  const isRim = (x: number, z: number) => was(x, z) >= K.shelf && N.some(([a, b]) => !(a && b) && outside(x + a, z + b));
  const inside: [number, number][] = [];
  for (let z = E.z0; z <= E.z1 + E.pad[1]; z += cs) for (let x = E.x0; x <= E.x1 + E.pad[0]; x += cs) if (was(x, z) >= K.shelf) (isRim(x, z) ? rim : inside).push([x, z]);
  const crest: [number, number][] = [];
  const edited: number[] = [];
  // WHAT HE JUMPS FROM: the fort's tops, and in the west the hillside before the rim
  const hf = new Heightfield({ originX: t.originX, originZ: t.originZ, cellSize: cs, cols: t.cols, rows: t.rows, heights: Array.from(base) });
  const from: [number, number, number][] = [];
  if (side === 'west') {
    const first = new Map<number, number>();
    for (const [x, z] of rim) first.set(x, Math.min(first.get(x) ?? Infinity, z));
    const L = K.hill;
    for (let x = L.x0; x <= L.x1; x++) {
      const end = (first.get(cs * Math.round(x / cs)) ?? -118) - 1;
      for (let z = L.z0; z < end; z++) {
        const y = hf.height(x, z);
        if (y > L.y0 && y <= L.y1 && stands(hf, x, z)) from.push([x, y, z]);
      }
    }
  }
  const need = (x: number, z: number) => {
    let y = 12;
    for (const [x0, z0, x1, z1, top] of K.tops) if (top > y && Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)) <= K.near) y = top;
    for (const [a, h, b] of from) if (h > y && Math.hypot(a - x, b - z) <= K.near) y = h;
    return y + K.over + K.hand;
  };
  for (const [x, z] of inside) {
    if (z > E.z1 || x > E.x1) continue;
    const near = rim.filter(([a, b]) => Math.max(Math.abs(a - x), Math.abs(b - z)) === cs);
    // (a corner of the shelf, low ground only across the diagonal, is crest too: left as rim it was a flat step)
    if (!near.length && !N.some(([a, b]) => outside(x + a, z + b))) continue;
    const head = Math.max(0, ...(E.heads as [number, number | null, number, number][]).map(([a, b, up, l]) => up * (1 - (Math.hypot(x - a, b === null ? 0 : z - b) / l) ** 2)));
    const y = Math.max(need(x, z), side === 'north' ? K.north.least : 0) + 0.5 * rough(x, z) + head;
    const top = Math.max(y, Math.max(-Infinity, ...near.map(([a, b]) => was(a, b))) + K.step);
    crest.push([x, z]);
    const i = at(x, z);
    if (H[i] < top - 0.01) (H[i] = top), edited.push(i);
  }
  return { crest, rim, edited: [...edited, ...cut], cut };
}

type ClearEdited = (b: LevelBuilder, changed: Uint8Array, before?: ArrayLike<number>) => unknown;
/** the late ground edit; returns the vertices it changed */
export function applyKingShelf(b: LevelBuilder, journey: boolean, clear: ClearEdited): number {
  if (!KING_SHELF_ON.on || !journey) return 0;
  const t = b.terrain;
  const before = Float64Array.from(t.heights);
  const rec: Sides<KingShelfRecord> = { west: shapeKingShelf(t, 'west'), east: shapeKingShelf(t, 'east'), north: shapeKingShelf(t, 'north') };
  const edited = [...rec.west.edited, ...rec.east.edited, ...rec.north.edited];
  const changed = new Uint8Array(t.heights.length);
  for (const i of edited) changed[i] = 1;
  clear(b, changed, before);
  if (t.paint) {
    const hf = new Heightfield(t);
    for (const i of edited) for (const j of [i, i - 1, i + 1, i - t.cols, i + t.cols]) if (hf.slopeDeg(t.originX + (j % t.cols) * t.cellSize, t.originZ + Math.floor(j / t.cols) * t.cellSize) > 35) t.paint[j] = 2;
  }
  BY_GROUND.set(t.heights, rec);
  return edited.length;
}

/** where the REAL player stands (`motor.ts`; `realStandable` in `forestGround.ts`) */
function stands(hf: Heightfield, x: number, z: number): boolean {
  if (hf.slopeDeg(x, z) <= 50.74) return true;
  const n = hf.normal(x, z);
  const l = Math.hypot(n.x, n.z) || 1;
  const [qx, qz] = [x - (BODY * n.x) / l, z - (BODY * n.z) / l];
  if (hf.slopeDeg(qx, qz) > MAX_WALK_SLOPE_DEG) return false;
  let sup = hf.height(x, z);
  for (const [a, b] of [[0.315, 0.315], [0.315, -0.315], [-0.315, 0.315], [-0.315, -0.315]]) sup = Math.max(sup, hf.height(x + a, z + b));
  return Math.abs(hf.height(qx, qz) - sup) <= 0.1;
}
const BODY = 0.35;

/** the stones along both crests, the west's first: `buildJourney`, in the block after the legs' late pieces */
export function capKingShelf(level: Level): void {
  const rec = BY_GROUND.get(level.terrain.heights);
  if (!KING_SHELF_ON.on || !rec) return;
  const west = capSide(level, rec.west, "the King's west crest");
  const east = capSide(level, rec.east, "the King's east crest");
  KING_SHELF_OF.set(level, { west, east, north: capSide(level, rec.north, "the King's north crest") });
}
function capSide(level: Level, rec: KingShelfRecord, name: string): KingShelfRecord & { caps: number[]; hollows: number } {
  const K = KING_SHELF;
  const S = K.stone;
  const w = S.half;
  const cs = level.terrain.cellSize;
  const hf = new Heightfield(level.terrain);
  const has = new Set(rec.crest.map(([x, z]) => `${x},${z}`));
  const is = (x: number, z: number) => has.has(`${x},${z}`);
  const stones: Omit<Solid, 'id'>[] = [];
  const stone = (x0: number, z0: number, x1: number, z1: number) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i <= 8; i++)
      for (let j = 0; j <= 8; j++) {
        const y = hf.height(x0 + ((x1 - x0) * i) / 8, z0 + ((z1 - z0) * j) / 8);
        lo = Math.min(lo, y);
        hi = Math.max(hi, y);
      }
    // (tops differ by 3 cm from one to the next: no two faces in one plane)
    stones.push({ leg: 1, box: { min: { x: x0, y: Math.min(lo, hi - 1.6) - 0.4, z: z0 }, max: { x: x1, y: hi + S.over + 0.03 * (stones.length % 3), z: z1 } }, material: 'rock', tag: S.tag, slideTop: true });
  };
  for (const [x, z] of rec.crest) {
    stone(x - w, z - w, x + w, z + w);
    if (is(x + cs, z)) stone(x + w, z - w, x + cs - w, z + w);
    if (is(x, z + cs)) stone(x - w, z + w, x + w, z + cs - w);
    for (const a of [-cs, cs])
      if (is(x + a, z + cs) && !is(x + a, z) && !is(x, z + cs)) for (const f of [0.3, 0.5, 0.7]) stone(x + a * f - w, z + cs * f - w, x + a * f + w, z + cs * f + w);
  }
  // THE HOLLOWS before the crest: over its own cells and the rim's, on the side of the low ground, any place he could still stand gets a stone
  const rim = new Set(rec.rim.map(([x, z]) => `${x},${z}`));
  const beside = ([x, z]: [number, number]) => rec.crest.some(([a, b]) => Math.max(Math.abs(a - x), Math.abs(b - z)) === cs);
  const cells = new Set<string>();
  const [front, back]: [number, number][][] = [[], []];
  for (const [x, z] of [...rec.crest, ...rec.rim.filter(beside)]) for (const a of [-cs, 0]) for (const b of [-cs, 0]) cells.add(`${x + a},${z + b}`);
  const seen = new Set<string>();
  for (const [x, z] of rec.crest)
    for (let a = -2 * cs; a <= 2 * cs; a += cs)
      for (let b = -2 * cs; b <= 2 * cs; b += cs) {
        const k = `${x + a},${z + b}`;
        if (seen.has(k) || has.has(k)) continue;
        seen.add(k);
        const y = hf.height(x + a, z + b);
        if (rim.has(k) || y < K.low) front.push([x + a, z + b]);
        else if (y >= 13 && beside([x + a, z + b])) back.push([x + a, z + b]);
      }
  const nearest = (L: [number, number][], x: number, z: number) => L.reduce((m, [a, b]) => Math.min(m, Math.hypot(a - x, b - z)), 9);
  let open: [number, number, number][] = [];
  for (const c of cells) {
    const [a, b] = c.split(',').map(Number);
    for (let i = 0; i < 24; i++)
      for (let j = 0; j < 24; j++) {
        const [x, z] = [a + i / 12, b + j / 12];
        const y = hf.height(x, z);
        if (y < 14 || !stands(hf, x, z) || stones.some(({ box: q }) => x > q.min.x - BODY && x < q.max.x + BODY && z > q.min.z - BODY && z < q.max.z + BODY)) continue;
        if (nearest(front, x, z) < nearest(back, x, z)) open.push([x, y, z]);
      }
  }
  let hollows = 0;
  for (; open.length && hollows < 8; hollows++) {
    const [x, , z] = open.reduce((m, q) => (q[1] > m[1] ? q : m));
    stone(x - 0.6, z - 0.6, x + 0.6, z + 0.6);
    open = open.filter(([a, , b]) => !(Math.abs(a - x) < 0.6 + BODY && Math.abs(b - z) < 0.6 + BODY));
  }
  return { ...rec, caps: addAfterLate(level, name, stones), hollows };
}
