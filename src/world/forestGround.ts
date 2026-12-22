// THE FOREST's GROUND (the user: "Build it as drawn" — the bamboo forest contained by the valley, not by walls; the lead
// c17f0960). A POST-STRETCH edit, in the stretched journey's NEW coordinates (the spur crosses the first cut at 632, so it
// cannot be made before the stretch): run at the end of `stretchJourney`, before the legs' post-stretch jobs (the journey
// coder's F5 placement then sees this ground).
//   (1) THE SPUR between the forest and the river: a knife ridge on the river's west bank from the stair top's ridge north to
//       its tip at z 678 — its river face rises from the water's west edge, its forest face from the floor 13 m west of it,
//       both at 3 m per m (71.6°), meeting in one crest (no flat top); the east face starts AT the water's edge, so there is
//       no bank behind it to walk along; the north tip a face too;
//   (2) THE EAST WALL brought down to the water: from the water's east edge to the rim (x 128) one face at 3 m per m, capped
//       at the rim's own height — the east floor (x 84 … 112, the river's bypass) is gone; the river runs between two faces
//       from the fall at z 538 (11.5 m: nobody swims up it) to the spur's tip;
//   (3) THE STAIR TOP's EAST SIDE: the ridge between the forest floor's south edge and leg 3's ground below (x 44 … the
//       spur, z 534 … 548) raised to a knife — nobody leaves the stair top sideways toward the river;
//   (4) THE TARN at (46, 621), r 6, 0.55 m deep, banks a body walks out of; the brook ends in it (its last 16 m, its mouth
//       fall and the reach below the fall removed); no deep-water zone;
//   (5) D6's NOTCH (the journey coder's window: off until its two rock boxes land — `FOREST_GROUND.notch.on`): a 4 m cut
//       through the spur at z 672 … 676 down to the strip's floor, sheer both sides.
// RAISE ONLY, except the tarn's bowl, the notch and the channel's bed (deepened past the swim depth). What stands on the cells it changes goes (decor, natural rocks and
// trunks, thickets), recorded in the stretch's `replaced` list; a structure there is reported, never moved. Nothing else moves.
// TODAY (`NEW_VALLEY.on`, below) of all this only the south row of (2), the rock shoulder at the old fall, is built, with that fall's deep pool
// and the west foot: the spur, the ridge, the river's channel, the tarn and the notch never run. Only the older tests, which switch the new valley
// off, still build them.
import type { Level, River, TerrainData } from '../core/contract';
import { MAX_WALK_SLOPE_DEG } from '../core/contract';
import { PhysicsWorld } from '../core/physics';
import { Heightfield } from '../core/terrain';
import type { StretchRecord } from './stretch';
import { RELIEF_OF } from './ascent/build';
import { LEG4_LOOP_CLEARINGS, LEG4_LOOP_SHELF, LEG4_ROAD_LOOP } from './relief';

export const FOREST_GROUND_ON = { on: true };
/** THE NEW VALLEY (the user's map, the captain's 6c80654d): the valley back at its full width — no spur, no ridge beside the
 *  stair, no lowered east wall, no tarn (the brook runs into the river again). What stays of this file: the rock shoulder and
 *  the deep pool at the old fall (z 530 … 540: nobody comes up the river round the Ronin) and the west foot. The cliff and the
 *  higher ground: `northLift.ts` */
export const NEW_VALLEY = { on: true };
export const FOREST_GROUND = {
  /** the knife's rise, m per m (71.6°: ≥ 70°) */
  k: 3,
  /** the river's surface along the spur (it falls 61.50 … 61.58 m over the stretch: the faces start from 61.6) */
  surface: 61.6,
  /** THE CHANNEL between the two faces (the lead's ruling on the movement coder's rows: no footing at the toes, no wading
   *  round the tip): its bed brought down to `deep` m under the surface — past the swim depth (0.8) — over its whole width,
   *  from the fall's lip (z 538: the strip up to it was a wade, the lead 3575d74d) to the spur's tip; each face's plane carried `under` m into the water (3.5: at 1.5 the step from the deep bed to the first dry vertex read 54–67°, and the water run stepped a body up onto it at the east wall's toe — the movement coder on b47efeb1), so the first dry
   *  vertex beside the water is already high on the face */
  channel: { z0: 538, deep: 1.6, under: 3.5, lip: 1.0 },
  /** THE PLUNGE POOL below the fall (the lead's 038b3eca: nobody from the lower reach to the channel): the lower reach's bed
   *  from z0 to the fall's foot brought down to `deep` m under its surface — no footing at the fall's foot, so no standing
   *  jump from the pool; the fall's face stands 9.2 m over it (the lip's bed 59.2 where the upper reach's water begins over
   *  the 50.0 surface) and no water joins the two reaches across it */
  pool: { z0: 530, deep: 1.6 },
  spur: { z0: 534, z1: 678, width: 13 },
  /** from the row after the fall's lip (538) — its south end a face rising from row 536, which stays as it is — to the tip */
  wall: { z0: 538, z1: 678, x1: 128 },
  /** the stair top's east side: x from 44 to the spur, z 534 … 548 (leg 3's ground at 52 south of it) */
  /** its planes' feet at 57 (south) and 68 (north): its crest 80–81 m — 12 m over the stair top's 68, and 9 m over the
   *  71 m shelves on its south side (seeds 6, 7, 8, 12) that a lower crest left within a grab of it */
  /** (its west end, beside the stair, x ≤ southWest.x1: its south face rising from southWest.south — the lead's efbf7f37 (b):
   *  a one-vertex bump of old ground at (48, 66.9, 536) stood out of the 57 plane, a standing place the static flood hopped
   *  from onto the hillside; a 62 foot along the whole ridge left seed 12 a face point 0.1 m inside the forest floor's reach) */
  ridge: { x0: 44, z0: 534, z1: 548, south: 57, north: 68, southWest: { x1: 50, south: 62 } },
  /** THE SPUR's SOUTH END carried south over the north end of leg 3's hillside (the lead's efbf7f37: the hillside's 66 m
   *  plateau stays reachable and leads nowhere): a knife from z0 to the spur's own south end, its west face rising at x0
   *  (the plateau's west edge: nothing west of it changes — the Ronin court's low ground at (63, 52, 504) stays) from the
   *  plateau's height on its row (its highest ground over x0 − 2 … x0 + 6), its east face from the lower reach's west
   *  water edge, its south end a face rising from z0: its crest 80 m and up */
  /** (z0 500, not 516: from the plateau south of 516 a Phase jump of 26 m over the lower reach, east of the knife, still
   *  landed in the channel; from 500 every plateau node stands > 35 m from its water) */
  /** (under 7, not the channel's 3.5: its east plane stands 7 m into the lower reach, so the two planes meet at 80 m and up
   *  on the 2 m grid from z 506 — 3.5 left the crest's vertices at 78, 6 at 79.3 beside the pool) */
  spurSouth: { x0: 66, z0: 500, under: 7 },
  /** its surface the brook's own at its end (64.2), its bed 0.5 m under it */
  tarn: { x: 46, z: 621, r: 6, surface: 64.2, depth: 0.5, blend: 2 },
  /** the brook's dry bed east of the tarn, filled to the floor beside it */
  groove: { x0: 50, x1: 62, z0: 617, z1: 626 },
  notch: { on: true, z0: 672, z1: 676, x1: 69 }, // (on: the journey coder's D6 slit boxes stand in it — the terrain coder's ask)
  /** THE WEST FOOT (the lead 3575d74d: the real player stood 6–17 m beyond the hunt's west edge, south of z 594): beyond
   *  the walker's floor (the hunt's bounds: `forestWalkerFloor`, the journey coder's flood) on its west side, from the
   *  stair top's row (z 562) to the village's (684), a face rising `k` m per m from `start` m beyond the floor's edge —
   *  the first vertex beyond keeps the edge vertex's slope under the walk limit, so the floor (the bounds) does not move —
   *  up to `rise` m over the highest floor within `reach` m (Phase's reach in the forest: 35 m; 8.2 m is the lip rule's
   *  6.7 + 1.5), within `band` m of the edge; raise only */
  /** (`flat`: the face rises from the FLAT floor's west edge — the westmost vertex, going in from the walker's floor's edge,
   *  that reads ≤ `flat`° — not from the walker's floor's own edge: the walker's floor's west rows ran up a 38–51° apron
   *  1.4–5.4 m over the flat floor, where a body stands and no hunter can arrive (the lead's e348aa44: the hunt's arrival
   *  test). The apron is the face now; the flat floor, and everything on it, is untouched) */
  westFoot: { start: 0.7, rise: 9.7, reach: 35, band: 40, z0: 562, z1: 684, flat: 31, low: 1.5 },
} as const;
export const FOREST_NOTCH = { on: FOREST_GROUND.notch.on };
/** (6) the west foot's switch (its test compares the build with it off: nothing inside the floor moves) */
export const FOREST_WEST_FOOT = { on: true };

export type ForestGroundRecord = {
  edited: number[];
  /** the spur's crest per 2 m row (new z): its x and height */
  crest: { z: number; x: number; y: number }[];
  removed: { solids: number[]; decor: number; zones: number[] };
  structuresOnEdited: string[];
  spawnsOnEdited: number[];
};
export const FOREST_GROUND_OF = new WeakMap<Level, ForestGroundRecord>();

type RiverLine = { at: (z: number) => { x: number; w: number } | null };
/** the main river through the forest (the reach whose line spans z 560 … 660): its centre and width at z */
function mainRiver(level: Level): RiverLine | null {
  const rv = level.rivers.find((r) => {
    const zs = r.points.map((p) => p.y);
    return Math.min(...zs) <= 560 && Math.max(...zs) >= 650 && r.points.every((p) => p.x > 60);
  });
  if (!rv) return null;
  return {
    at: (z) => {
      for (let i = 0; i + 1 < rv.points.length; i++) {
        const a = rv.points[i];
        const b = rv.points[i + 1];
        const lo = Math.min(a.y, b.y);
        const hi = Math.max(a.y, b.y);
        if (z < lo - 1e-9 || z > hi + 1e-9) continue;
        const f = hi - lo < 1e-9 ? 0 : (z - a.y) / (b.y - a.y);
        return { x: a.x + (b.x - a.x) * f, w: rv.widths[i] + (rv.widths[i + 1] - rv.widths[i]) * f };
      }
      return null;
    },
  };
}

/** THE FOREST's GROUND: applied in place to a stretched journey (no-op without its river or with the switch off). */
export function applyForestGround(level: Level, rec: StretchRecord): void {
  if (!FOREST_GROUND_ON.on) return;
  const R = mainRiver(level);
  if (!R) return;
  const F = FOREST_GROUND;
  const t = level.terrain;
  const H = t.heights;
  const cs = t.cellSize;
  const C = t.cols;
  const base = Float64Array.from(H);
  const X = (c: number) => t.originX + c * cs;
  const Z = (r: number) => t.originZ + r * cs;
  const col = (x: number) => Math.round((x - t.originX) / cs);
  const row = (z: number) => Math.round((z - t.originZ) / cs);
  const at = (x: number, z: number) => base[row(z) * C + col(x)];
  const changed = new Uint8Array(H.length);
  const set = (i: number, h: number) => {
    if (Math.abs(H[i] - h) > 1e-6) {
      H[i] = h;
      changed[i] = 1;
    }
  };
  const raise = (i: number, h: number) => {
    if (h > H[i] + 0.05) set(i, h);
  };
  const crest: ForestGroundRecord['crest'] = [];
  // (1) THE SPUR, (3) THE RIDGE and (5) THE NOTCH — one knife: per row, the river face from the water's west edge, the forest
  // face from the floor `width` m west of it, the north tip's face, the notch's two faces
  for (let r = row(F.spur.z0); r <= row(F.spur.z1 + 8) && !NEW_VALLEY.on; r++) {
    const z = Z(r);
    const rv = R.at(Math.min(Math.max(z, 543.1), 768));
    if (!rv) continue;
    const eW = rv.x - rv.w / 2;
    const w0 = eW - F.spur.width;
    const floor0 = at(Math.round(w0 / cs) * cs, Math.min(z, F.spur.z1));
    let best = { x: 0, y: -Infinity };
    for (let c = col(w0) - 1; c <= col(eW); c++) {
      const x = X(c);
      if (x > eW) continue;
      let h = Math.min(F.surface + F.k * (eW - x + F.channel.under), floor0 + F.k * (x - w0));
      h = Math.min(h, floor0 + F.k * (F.spur.z1 - z)); // (the north tip)
      // (D6's notch: its rows down to the floor and nothing beyond them — the rows either side keep the spur's full crest, so the
      // notch's sides are the 2 m step from the crest to the floor (sheer); a sloped side lowered the crest beside it to 6 m over
      // the forest floor)
      // (only to x 69, inside the slit boxes' east end (71): from there the river face stands, the boxes' ends in its rock —
      // the notch cut to the water left a dry strip between the boxes and the channel a swimmer stood in)
      if ((F.notch.on || FOREST_NOTCH.on) && z >= F.notch.z0 - 1e-6 && z <= F.notch.z1 + 1e-6 && x <= F.notch.x1 + 1e-6) h = Math.min(h, at(x, z));
      const i = r * C + c;
      raise(i, h);
      if (H[i] > best.y) best = { x, y: H[i] };
    }
    if (z >= F.spur.z0 && z <= F.spur.z1) crest.push({ z, x: best.x, y: best.y });
  }
  // (3) the ridge at the stair top's east side: x from the stair's side to the spur, rising from the forest floor's south edge
  // (north) and from leg 3's ground (south) to a knife; its west end a sheer step at x 44, beside the stair
  for (let r = row(F.ridge.z0); r <= row(F.ridge.z1) && !NEW_VALLEY.on; r++) {
    const z = Z(r);
    const rv = R.at(Math.max(z, 543.1));
    if (!rv) continue;
    const eW = rv.x - rv.w / 2;
    for (let c = col(F.ridge.x0); X(c) <= eW; c++) {
      // (its west end a sheer step from the stair's side, not a third plane: two planes meet in one east-west knife; three met
      // in creases a body could stand on, seed 12)
      const foot = X(c) <= F.ridge.southWest.x1 + 1e-6 ? F.ridge.southWest.south : F.ridge.south;
      const h = Math.min(F.ridge.north + F.k * (F.ridge.z1 - z), foot + F.k * (z - F.ridge.z0));
      raise(r * C + c, h);
    }
  }
  // (2) THE EAST WALL: from the water's east edge up to the rim, capped at the rim's height on its row
  for (let r = row(F.wall.z0); r <= row(NEW_VALLEY.on ? F.wall.z0 + 2 : F.wall.z1); r++) {
    const z = Z(r);
    const rv = R.at(Math.max(z, 543.1));
    if (!rv) continue;
    const eE = rv.x + rv.w / 2;
    // (capped at the highest ground east of the wall on its row, x 120 … 136 — the rim's own top short of the valley edges'
    // crest band (|x| ≥ 138), so this edit never depends on that pass: at the stair top's end the ground at x 128 alone is
    // only 68 … 76)
    let cap = -Infinity;
    for (let x = 120; x <= 136; x += cs) cap = Math.max(cap, at(x, z));
    for (let c = col(eE); X(c) <= F.wall.x1; c++) {
      const x = X(c);
      if (x < eE) continue;
      // (its south end a sheer step down to the fall's plunge: a face rising from the plunge left a ledge at the brink
      // beside the fall's lip)
      raise(r * C + c, Math.min(F.surface + F.k * (x - eE + F.channel.under), cap));
    }
  }
  // (2b) THE FALL's EAST FLANK (the lead's 038b3eca): south of the wall, beside the plunge pool, the old east floor stood at
  // 62 — a ledge level with the upper reach 4 m from its brink; the wall's plane carried down to the lower reach's water,
  // from the pool's row after its bank (z 532) to the wall's first row
  {
    // (the reach the fall pours into: its surface at the fall's foot, its first point in the plunge — as World Art's `receives`)
    const fall = level.falls?.find((f) => Math.abs(f.lip.z - F.channel.z0) < 2 && f.lip.x > 66 && f.lip.x < 92);
    const low = fall && level.rivers.find((rv) => Math.abs(fall.foot.y - rv.surfaceY[0]) <= 0.5 && Math.hypot(fall.foot.x - rv.points[0].x, fall.foot.z - rv.points[0].y) <= rv.widths[0] / 2 + 2.5);
    if (low) {
      const eE = low.points[0].x + low.widths[0] / 2;
      for (let r = row(F.pool.z0 + 2); r < row(F.wall.z0); r++) {
        const z = Z(r);
        let cap = -Infinity;
        for (let x = 120; x <= 136; x += cs) cap = Math.max(cap, at(x, z));
        for (let c = col(eE); X(c) <= F.wall.x1; c++) {
          const x = X(c);
          if (x < eE) continue;
          raise(r * C + c, Math.min(low.surfaceY[0] + F.k * (x - eE + F.channel.under), cap));
        }
      }
      // (6) THE SPUR's SOUTH END (the lead's efbf7f37): per row from z0 to the spur's first, the knife between the hillside
      // (its west face from x0) and the lower reach (its east face from the water's west edge, `under` m into the water)
      const lowAt = (z: number) => {
        const P = low.points;
        for (let k = 1; k < P.length; k++) {
          const a = P[k - 1];
          const b = P[k];
          if ((z - a.y) * (z - b.y) <= 0 && a.y !== b.y) {
            const u = (z - a.y) / (b.y - a.y);
            return { x: a.x + u * (b.x - a.x), w: low.widths[k - 1] + u * (low.widths[k] - low.widths[k - 1]) };
          }
        }
        return { x: P[0].x, w: low.widths[0] };
      };
      const S = F.spurSouth;
      // (on through the spur's first rows to the fall's lip row: where the ridge's knife meets the spur's the crest stood at
      // 80, 6.1 m over seed 7's 73.9 m shelf on the ridge's south side — the knife's planes lift it to 82 and up)
      for (let r = row(S.z0); r <= row(F.channel.z0) && !NEW_VALLEY.on; r++) {
        const z = Z(r);
        const L = lowAt(z);
        const eW = L.x - L.w / 2;
        let floor0 = -Infinity;
        for (let x = S.x0 - 2; x <= S.x0 + 6; x += cs) floor0 = Math.max(floor0, at(x, z));
        for (let c = col(S.x0); X(c) <= eW; c++) {
          const x = X(c);
          raise(r * C + c, Math.min(low.surfaceY[0] + F.k * (eW - x + S.under), floor0 + F.k * (x - S.x0), floor0 + F.k * (z - S.z0)));
        }
      }
    }
  }
  // THE CHANNEL: every vertex the water covers between the faces, from the fall's lip to the spur's tip, at least `deep` m
  // under its surface — no footing in the water, no wading round the tip (the faces meet the water sheer); the water as the
  // physics sees it (the reach's round end at the fall's lip included)
  {
    const water = new PhysicsWorld({ terrain: t, solids: [], zones: [], rivers: [...level.rivers] } as unknown as Level);
    for (let r = row(F.channel.z0); r <= row(F.spur.z1) && !NEW_VALLEY.on; r++) {
      const z = Z(r);
      const rv = R.at(Math.max(z, 543.1));
      if (!rv) continue;
      for (let c = col(rv.x - rv.w / 2 - 4); c <= col(rv.x + rv.w / 2 + 4); c++) {
        const x = X(c);
        // (the vertex, or the water within a metre north of it: the fall's lip row, whose vertices sit at the reach's edge)
        const w = water.waterAt(x, z) ?? water.waterAt(x, z + 1);
        if (!w || w.depth <= 0.01) continue;
        const i = r * C + c;
        if (H[i] > w.surfaceY - F.channel.deep) set(i, w.surfaceY - F.channel.deep);
      }
    }
    // (the fall's lip row itself: between the faces it drops to the fall below it — the reach's round end leaves a strip of
    // shallow water and dry bed at the brink, footing at the top of an 11.5 m fall; with the lip row down at the fall's own
    // ground the water there is deep and the dry edge is the fall's face)
    // (to `lip` m under the lip's surface — 1.0: deep enough to swim, not stand (0.8), and as high as that allows, so the lip
    // the lower reach must reach stands highest over it (the lead's 038b3eca); and no lower than 2.6 m: the drawn reach's lip vertex may stand at most 2.6 m over its bed where
    // the fall is a cliff cell's, World Art's `waterContact`; the dry edge the reach's round end leaves at the brink then
    // reads too steep to stand on, the fall's face a metre south of it)
    const rL = row(F.channel.z0);
    const rv = R.at(543.1);
    if (rv && !NEW_VALLEY.on)
      for (let c = col(rv.x - rv.w / 2); c <= col(rv.x + rv.w / 2); c++) {
        const i = rL * C + c;
        const lipBed = 61.5 - F.channel.lip;
        // (the outer 2 m each side — beyond the reach's round end, dry: the faces' feet come up there, steep beside the lip)
        if (Math.abs(X(c) - rv.x) >= rv.w / 2 - 2) {
          // (on the faces' own planes, so the lip's corners read as the faces do)
          const off = Math.abs(X(c) - rv.x) - rv.w / 2;
          raise(i, F.surface + F.k * (off + F.channel.under));
          continue;
        }
        const below = Math.max(Math.min(H[i - C], H[i - 2 * C]), lipBed);
        if (H[i] < F.surface + 0.5 && below < H[i]) set(i, below);
      }
    // (5) THE PLUNGE POOL: the lower reach's water from the pool's south row to the fall's foot, deep
    const fall = level.falls?.find((f) => Math.abs(f.lip.z - F.channel.z0) < 2 && f.lip.x > 66 && f.lip.x < 92);
    if (fall)
      for (let r = row(F.pool.z0); r < rL; r++)
        for (let c = col(66); c <= col(92); c++) {
          const w = water.waterAt(X(c), Z(r));
          if (!w || w.depth <= 0.01 || Math.abs(w.surfaceY - fall.foot.y) > 0.6) continue;
          const i = r * C + c;
          if (H[i] > w.surfaceY - F.pool.deep) set(i, w.surfaceY - F.pool.deep);
        }
  }
  // (4) THE TARN: a bowl 0.55 m under its surface to r 4.5, its banks up to the surface at r 6, blended to the ground by r 8;
  // the brook's dry bed east of it filled to the floor beside it
  if (!NEW_VALLEY.on) {
    const T = F.tarn;
    for (let r = row(T.z - T.r - T.blend); r <= row(T.z + T.r + T.blend); r++)
      for (let c = col(T.x - T.r - T.blend); c <= col(T.x + T.r + T.blend); c++) {
        const d = Math.hypot(X(c) - T.x, Z(r) - T.z);
        const i = r * C + c;
        if (d <= T.r - 1.5) set(i, T.surface - T.depth);
        else if (d <= T.r) set(i, T.surface - T.depth + (T.depth * (d - (T.r - 1.5))) / 1.5);
        // (the ring never below the surface: no ground under the water's level just outside it)
        else if (d <= T.r + T.blend) set(i, Math.max(T.surface, T.surface + ((base[i] - T.surface) * (d - T.r)) / T.blend));
      }
    const G = F.groove;
    for (let r = row(G.z0); r <= row(G.z1); r++)
      for (let c = col(G.x0); c <= col(G.x1); c++) {
        const i = r * C + c;
        if (Math.hypot(X(c) - T.x, Z(r) - T.z) <= T.r + T.blend) continue;
        raise(i, Math.min(at(X(c), G.z0 - 2), at(X(c), G.z1 + 2)));
      }
    // the water: the brook ends at the tarn (its points east of the tarn's west edge dropped); its mouth's fall and the reach
    // below it removed; the tarn a short reach whose round ends make its disc
    const brook = level.rivers.find((rv) => rv.points.length >= 2 && Math.abs(rv.points[0].x + 14) < 0.5 && Math.abs(rv.points[0].y - 625) < 0.5);
    if (brook) {
      const keep = brook.points.map((p, i) => ({ p, w: brook.widths[i], s: brook.surfaceY[i] })).filter((q) => q.p.x <= T.x - T.r + 0.5);
      brook.points = keep.map((q) => q.p);
      brook.widths = keep.map((q) => q.w);
      brook.surfaceY = keep.map((q) => q.s);
    }
    level.rivers = level.rivers.filter((rv) => !(rv.points.length >= 2 && rv.points.every((p) => Math.abs(p.y - 621) < 0.6 && p.x > 58 && p.x < 76)));
    if (level.falls) level.falls = level.falls.filter((f) => !(Math.abs(f.lip.x - 58) < 0.6 && Math.abs(f.lip.z - 621) < 0.6));
    const tarn: River = { leg: brook?.leg, points: [{ x: T.x - 0.1, y: T.z }, { x: T.x + 0.1, y: T.z }], widths: [T.r * 2, T.r * 2], surfaceY: [T.surface, T.surface], flow: 0 };
    level.rivers.push(tarn);
  }
  // (6) THE WEST FOOT: the walker's floor on the ground as it now stands (the hunt's bounds are traced from the same flood
  // after this edit; nothing it reaches is touched, and its edge vertices keep their slope), and beyond its west edge the face
  if (FOREST_WEST_FOOT.on) {
    const W = F.westFoot;
    const footRaise = new Map<number, number>();
    const base0 = Float64Array.from(H);
    const floor = forestWalkerFloor({ ...level, terrain: t });
    // the FLAT floor's west edge per row (from the walker's floor's westmost vertex, in to the first that reads ≤ `flat`°)
    // and the floor's vertices
    const hf0 = new Heightfield(t);
    const edge: { x: number; z: number; y: number }[] = [];
    const floorV: { x: number; z: number; y: number }[] = [];
    for (let z = W.z0; z <= W.z1 + 1e-9; z += cs) {
      let x0 = Infinity;
      for (let x = -130; x <= 88; x += cs)
        if (floor(x, z)) {
          x0 = Math.min(x0, x);
          floorV.push({ x, z, y: H[row(z) * C + col(x)] });
        }
      if (x0 === Infinity) continue;
      let xf = x0;
      for (let x = x0; x <= x0 + 16 + 1e-9; x += cs)
        if (floor(x, z) && hf0.slopeDeg(x, z) <= W.flat) {
          xf = x;
          break;
        }
      edge.push({ x: xf, z, y: H[row(z) * C + col(xf)] });
    }
    const westOf = new Map(edge.map((e) => [e.z, e.x]));
    const loopRoadD = (x: number, z: number) => {
      let m = Infinity;
      const P = LEG4_ROAD_LOOP.points;
      for (let k = 1; k < P.length; k++) {
        const [ax, , az] = P[k - 1];
        const [bx, , bz] = P[k];
        const ex = bx - ax;
        const ez = bz - az;
        const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
        m = Math.min(m, Math.hypot(ax + ex * u - x, az + ez * u - z));
      }
      return m;
    };
    for (let r = row(W.z0); r <= row(W.z1); r++) {
      const z = Z(r);
      const xe = westOf.get(z);
      if (xe === undefined) continue;
      for (let c = col(xe - W.band); c < col(xe); c++) {
        const x = X(c);
        if (x >= xe - 1e-6) continue;
        // (the forest loop's graded ground — the bench's shelf and its clearings — stays level as graded: its edge beyond the
        // walker's floor is its own back face's foot, which reads steep)
        if ([LEG4_LOOP_SHELF, ...Object.values(LEG4_LOOP_CLEARINGS)].some((q) => x >= q.x0 - 1e-6 && x <= q.x1 + 1e-6 && z >= q.z0 - 1e-6 && z <= q.z1 + 1e-6)) continue;
        // (nor the loop's road and its shoulders: graded across ≤ 10°, as built)
        if (loopRoadD(x, z) <= LEG4_ROAD_LOOP.width / 2 + 2.5) continue;
        // (a vertex of the walker's floor west of the flat edge but no more than `low` m over it is the floor's own: a
        // body there stands within a hunter's reach — left as it is)
        if (floor(x, z) && H[r * C + c] <= (edge.find((e) => Math.abs(e.z - z) < 1e-6)?.y ?? Infinity) + W.low) continue;
        // the nearest edge point (west of it) and the highest floor within reach
        let d = Infinity;
        let hR = 0;
        for (const e of edge) {
          if (x >= e.x) continue;
          const dd = Math.hypot(x - e.x, z - e.z);
          if (dd < d) [d, hR] = [dd, e.y];
        }
        if (d > W.band) continue;
        let top = -Infinity;
        for (const f of floorV) if (Math.abs(f.z - z) <= W.reach && Math.hypot(f.x - x, f.z - z) <= W.reach) top = Math.max(top, f.y);
        const i = r * C + c;
        // (on the face, or at its top: a vertex the face would leave within 2.5 m under the top comes to the top — the
        // triangle between them, under 50°, would be a ledge below the lip rule's 8.2 m)
        const p = hR + F.k * (d - W.start);
        const h = p <= top + W.rise - 2.5 ? p : top + W.rise;
        if (h > H[i] + 0.05) footRaise.set(i, h);
      }
    }
    // (no floor vertex may steepen past the walk limit — the walker's floor, and so the bounds, must not move: a raise next to
    // the floor is lowered, halving toward the ground it rose from, until every floor vertex beside it reads ≤ 49.5°)
    for (const [i, h] of footRaise) H[i] = h;
    const hfw = new Heightfield(t);
    // (the FLAT floor's vertices: those from its west edge in — the apron west of it is the face's)
    const floorK = new Set<number>();
    for (const f of floorV) if (f.x >= (westOf.get(f.z) ?? -Infinity) - 1e-6) floorK.add(row(f.z) * C + col(f.x));
    for (let pass = 0; pass < 12; pass++) {
      let bad = 0;
      for (const k of floorK) {
        if (hfw.slopeDeg(X(k % C), Z(Math.floor(k / C))) <= 49.5) continue;
        bad++;
        // (its 4-neighbours only: the slope reads the ground a metre either way along the grid's lines)
        for (const j of [k - 1, k + 1, k - C, k + C]) {
          const h = footRaise.get(j);
          if (h === undefined || floorK.has(j)) continue;
          const h2 = base0[j] + (H[j] - base0[j]) * 0.5;
          H[j] = h2;
          footRaise.set(j, h2);
        }
      }
      if (!bad) break;
    }
    for (const [i, h] of footRaise) {
      H[i] = base0[i];
      if (h > base0[i] + 0.05) set(i, h);
    }
  }
  // (paint: the faces rock)
  const hf = new Heightfield(t);
  if (t.paint) for (let i = 0; i < H.length; i++) if (changed[i]) t.paint[i] = hf.slopeDeg(X(i % C), Z(Math.floor(i / C))) > 35 ? 2 : 0;
  // WHAT STOOD ON THE CHANGED CELLS: decor, natural rocks and trunks, thickets go (recorded); structures and spawns reported
  const onCell = (x: number, z: number) => {
    const c = Math.floor((x - t.originX) / cs);
    const r = Math.floor((z - t.originZ) / cs);
    for (const [dc, dr] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const cc = c + dc;
      const rr = r + dr;
      if (cc >= 0 && rr >= 0 && cc < C && rr < t.rows && changed[rr * C + cc]) return true;
    }
    return false;
  };
  const touches = (b: { min: { x: number; z: number }; max: { x: number; z: number } }) => {
    for (let x = b.min.x; x <= b.max.x + 1e-6; x += Math.max(0.25, Math.min(1, b.max.x - b.min.x)))
      for (let z = b.min.z; z <= b.max.z + 1e-6; z += Math.max(0.25, Math.min(1, b.max.z - b.min.z))) if (onCell(Math.min(x, b.max.x), Math.min(z, b.max.z))) return true;
    return false;
  };
  const natural = (s: Level['solids'][number]) => s.tag === 'trunk' || (s.material === 'rock' && (s.tag === undefined || s.tag === 'rock'));
  const replaced = (rec.replaced ??= []);
  const by = 'the forest ground';
  const removedSolids: number[] = [];
  const structuresOnEdited: string[] = [];
  level.solids = level.solids.filter((s) => {
    if (!touches(s.box)) return true;
    if (natural(s)) {
      removedSolids.push(s.id);
      replaced.push({ kind: 'solid', id: s.id, by, removed: true });
      return false;
    }
    structuresOnEdited.push(`#${s.id} ${s.tag ?? ''}`);
    return true;
  });
  let decor = 0;
  level.decor = level.decor.filter((d) => {
    if (!onCell(d.pos.x, d.pos.z)) return true;
    decor++;
    replaced.push({ kind: 'decor', id: d.id, by, removed: true });
    return false;
  });
  const zonesRemoved: number[] = [];
  level.zones = level.zones.filter((q) => {
    if (q.kind !== 'thicket' || !touches(q.box)) return true;
    zonesRemoved.push(q.id);
    replaced.push({ kind: 'zone', id: q.id, by, removed: true });
    return false;
  });
  const spawnsOnEdited = level.spawns.enemies.filter((e) => onCell(e.pos.x, e.pos.z)).map((e) => e.id);
  // (its faces declared: a cell any of whose corners it changed, and the cells beside them)
  const rInfo = RELIEF_OF.get(level);
  if (rInfo)
    rInfo.extraFeature = (x, z) => {
      const c = Math.floor((x - t.originX) / cs);
      const r = Math.floor((z - t.originZ) / cs);
      for (let dr = -1; dr <= 2; dr++)
        for (let dc = -1; dc <= 2; dc++) {
          const cc = c + dc;
          const rr = r + dr;
          if (cc >= 0 && rr >= 0 && cc < C && rr < t.rows && changed[rr * C + cc]) return true;
        }
      return false;
    };
  FOREST_GROUND_OF.set(level, {
    edited: [...changed.keys()].filter((i) => changed[i]),
    crest,
    removed: { solids: removedSolids, decor, zones: zonesRemoved },
    structuresOnEdited,
    spawnsOnEdited,
  });
}

/** THE FOREST FLOOR's OUTLINE for the hunt (`Hunt.bounds`: a closed XZ polygon in the level's coordinates): the floor a body
 *  reaches from the paths, from the stair's top step (its south edge, z 562) to the village's opening (its north edge, z 684),
 *  between the west mountain's foot and the spur's foot — per 2 m row its reached extent, the polygon through those ends.
 *  Each edge is classed: `entry` (the stair's top step), `village` (the opening north), `rock` (the west side: the steep band
 *  and the mountain) or `spur`, with its LIP: the least height of the ground 4 … 12 m beyond it over the edge. */
export type OutlineEdge = { from: { x: number; z: number }; to: { x: number; z: number }; kind: 'entry' | 'village' | 'rock' | 'spur' | 'drop'; lip?: number };
export function forestFloorOutline(level: Level, reached: (x: number, z: number) => boolean, z0 = 562, z1 = 684): { polygon: { x: number; z: number }[]; edges: OutlineEdge[] } {
  const t: TerrainData = level.terrain;
  const hf = new Heightfield(t);
  const rec = FOREST_GROUND_OF.get(level);
  const crestAt = (z: number) => rec?.crest.reduce((b, c) => (Math.abs(c.z - z) < Math.abs(b.z - z) ? c : b), rec.crest[0])?.x ?? 64;
  const west: { x: number; z: number }[] = [];
  const east: { x: number; z: number }[] = [];
  for (let z = z0; z <= z1 + 1e-9; z += 2) {
    let x0 = Infinity;
    let x1 = -Infinity;
    const xe = crestAt(Math.min(z, FOREST_GROUND.spur.z1)) - 2;
    for (let x = -120; x <= xe; x += 2)
      if (reached(x, z)) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
      }
    if (x0 === Infinity) continue;
    west.push({ x: x0, z });
    east.push({ x: x1, z });
  }
  // (rows whose end is unchanged from the rows either side are dropped: a straight edge is one edge)
  const thin = (pts: { x: number; z: number }[]) => pts.filter((p, i) => i === 0 || i === pts.length - 1 || !(pts[i - 1].x === p.x && pts[i + 1].x === p.x));
  const W = thin(west);
  const E = thin(east);
  const polygon = [...W, ...E.slice().reverse()];
  // (the lip: the least, along the edge, of the highest ground 4 … 12 m beyond it — along its outward normal — over the edge;
  // the polygon runs north up its west side and south down its east side: outward is the edge's left)
  const lip = (a: { x: number; z: number }, b: { x: number; z: number }) => {
    const L = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const nx = -(b.z - a.z) / L;
    const nz = (b.x - a.x) / L;
    let m = Infinity;
    for (let f = 0; f <= 1 + 1e-9; f += 0.25) {
      const x = a.x + (b.x - a.x) * f;
      const z = a.z + (b.z - a.z) * f;
      let hi = -Infinity;
      for (let d = 4; d <= 12; d += 2) hi = Math.max(hi, hf.height(x + nx * d, z + nz * d));
      m = Math.min(m, hi - hf.height(x, z));
    }
    return Math.round(m * 10) / 10;
  };
  const tip = FOREST_GROUND.spur.z1;
  const edges: OutlineEdge[] = [];
  // (a west edge whose ground beyond is not higher by 2 m is not rock: the floor's own edge over lower ground — a `drop`, its
  // lip the (negative) height of that ground)
  for (let i = 0; i + 1 < W.length; i++) {
    const l = lip(W[i], W[i + 1]);
    edges.push({ from: W[i], to: W[i + 1], kind: l >= 2 ? 'rock' : 'drop', lip: l });
  }
  edges.push({ from: W[W.length - 1], to: E[E.length - 1], kind: 'village' });
  // (north of the spur's tip the floor's east side is the village's riverside: part of the opening)
  for (let i = E.length - 1; i > 0; i--) edges.push(E[i - 1].z >= tip ? { from: E[i], to: E[i - 1], kind: 'village' } : { from: E[i], to: E[i - 1], kind: 'spur', lip: lip(E[i], E[i - 1]) });
  edges.push({ from: E[0], to: W[0], kind: 'entry' });
  return { polygon, edges };
}

/** THE WALKER's FLOOR (the journey coder's flood, `floodFrom` in its forestHunt.ts — the hunt's bounds are its outline):
 *  from the stair's top (22, 563), 2 m vertices of x −130 … 88, z 520 … 738, 4-neighbour, walkable (the vertex's slope ≤ the
 *  walk limit), dry, no step over 1.2 m. */
export function forestWalkerFloor(level: Level, x0 = 22, z0 = 563): (x: number, z: number) => boolean {
  const hf = new Heightfield(level.terrain);
  const water = new PhysicsWorld({ terrain: level.terrain, solids: [], zones: [], rivers: [...level.rivers] } as unknown as Level);
  const X0 = -130;
  const Z0 = 520;
  const C = 110;
  const R = 110;
  const cell = (x: number, z: number) => [Math.round((x - X0) / 2), Math.round((z - Z0) / 2)] as const;
  const ok = (c: number, r: number) => {
    const x = X0 + c * 2;
    const z = Z0 + r * 2;
    return c >= 0 && r >= 0 && c < C && r < R && hf.slopeDeg(x, z) <= MAX_WALK_SLOPE_DEG && !water.waterAt(x, z);
  };
  const seen = new Uint8Array(C * R);
  const [sc, sr] = cell(x0, z0);
  const q: number[] = [sc + sr * C];
  seen[sc + sr * C] = 1;
  while (q.length) {
    const k = q.pop()!;
    const c = k % C;
    const r = (k - c) / C;
    const h = hf.height(X0 + c * 2, Z0 + r * 2);
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nc = c + dc;
      const nr = r + dr;
      const nk = nc + nr * C;
      if (nc < 0 || nr < 0 || nc >= C || nr >= R || seen[nk] || !ok(nc, nr)) continue;
      if (Math.abs(hf.height(X0 + nc * 2, Z0 + nr * 2) - h) > 1.2) continue;
      seen[nk] = 1;
      q.push(nk);
    }
  }
  return (x: number, z: number) => {
    const [c, r] = cell(x, z);
    return c >= 0 && r >= 0 && c < C && r < R && !!seen[c + r * C];
  };
}

/** Where the REAL player stands (the movement coder's rule, `motor.ts`): the terrain's normal within the walk limit (once
 *  walking, its hysteresis: 50.74°), or a rounded lip — a steeper centre whose ground one body radius (0.35 m) uphill is
 *  within the limit and within 0.1 m of the footprint's support (the highest of the centre and four corners ± 0.315 m). */
export function realStandable(hf: Heightfield, x: number, z: number): boolean {
  const lim = 50.74;
  if (hf.slopeDeg(x, z) <= lim) return true;
  const n = hf.normal(x, z);
  const l = Math.hypot(n.x, n.z) || 1;
  const ux = -n.x / l;
  const uz = -n.z / l;
  const qx = x + 0.35 * ux;
  const qz = z + 0.35 * uz;
  if (hf.slopeDeg(qx, qz) > MAX_WALK_SLOPE_DEG) return false;
  let sup = hf.height(x, z);
  for (const [dx, dz] of [[0.315, 0.315], [0.315, -0.315], [-0.315, 0.315], [-0.315, -0.315]]) sup = Math.max(sup, hf.height(x + dx, z + dz));
  return Math.abs(hf.height(qx, qz) - sup) <= 0.1;
}
