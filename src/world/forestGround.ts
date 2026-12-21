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
import type { Level, River, TerrainData } from '../core/contract';
import { Heightfield } from '../core/terrain';
import type { StretchRecord } from './stretch';
import { RELIEF_OF } from './ascent/build';

export const FOREST_GROUND_ON = { on: true };
export const FOREST_GROUND = {
  /** the knife's rise, m per m (71.6°: ≥ 70°) */
  k: 3,
  /** the river's surface along the spur (it falls 61.50 … 61.58 m over the stretch: the faces start from 61.6) */
  surface: 61.6,
  /** THE CHANNEL between the two faces (the lead's ruling on the movement coder's rows: no footing at the toes, no wading
   *  round the tip): its bed brought down to `deep` m under the surface — past the swim depth (0.8) — over its whole width,
   *  from 8 m north of the fall's lip to the spur's tip; each face's plane carried `under` m into the water, so the first dry
   *  vertex beside the water is already high on the face */
  channel: { z0: 546, deep: 1.6, under: 1.5 },
  spur: { z0: 534, z1: 678, width: 13 },
  /** from the row after the fall's lip (538) — its south end a face rising from row 536, which stays as it is — to the tip */
  wall: { z0: 538, z1: 678, x1: 128 },
  /** the stair top's east side: x from 44 to the spur, z 534 … 548 (leg 3's ground at 52 south of it) */
  /** its north plane's foot at 65 (the lead's 8.2 m over every reached top: its crest 77 m, 9 m over the stair top's 68) */
  ridge: { x0: 44, z0: 534, z1: 548, south: 52, north: 65 },
  /** its surface the brook's own at its end (64.2), its bed 0.5 m under it */
  tarn: { x: 46, z: 621, r: 6, surface: 64.2, depth: 0.5, blend: 2 },
  /** the brook's dry bed east of the tarn, filled to the floor beside it */
  groove: { x0: 50, x1: 62, z0: 617, z1: 626 },
  notch: { on: true, z0: 672, z1: 676 }, // (on: the journey coder's D6 slit boxes stand in it — the terrain coder's ask)
} as const;
export const FOREST_NOTCH = { on: FOREST_GROUND.notch.on };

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
  for (let r = row(F.spur.z0); r <= row(F.spur.z1 + 8); r++) {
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
      if ((F.notch.on || FOREST_NOTCH.on) && z >= F.notch.z0 - 1e-6 && z <= F.notch.z1 + 1e-6) h = Math.min(h, at(x, z));
      const i = r * C + c;
      raise(i, h);
      if (H[i] > best.y) best = { x, y: H[i] };
    }
    if (z >= F.spur.z0 && z <= F.spur.z1) crest.push({ z, x: best.x, y: best.y });
  }
  // (3) the ridge at the stair top's east side: x from the stair's side to the spur, rising from the forest floor's south edge
  // (north) and from leg 3's ground (south) to a knife; its west end a sheer step at x 44, beside the stair
  for (let r = row(F.ridge.z0); r <= row(F.ridge.z1); r++) {
    const z = Z(r);
    const rv = R.at(Math.max(z, 543.1));
    if (!rv) continue;
    const eW = rv.x - rv.w / 2;
    for (let c = col(F.ridge.x0); X(c) <= eW; c++) {
      // (its west end a sheer step from the stair's side, not a third plane: two planes meet in one east-west knife; three met
      // in creases a body could stand on, seed 12)
      const h = Math.min(F.ridge.north + F.k * (F.ridge.z1 - z), F.ridge.south + F.k * (z - F.ridge.z0));
      raise(r * C + c, h);
    }
  }
  // (2) THE EAST WALL: from the water's east edge up to the rim, capped at the rim's height on its row
  for (let r = row(F.wall.z0); r <= row(F.wall.z1); r++) {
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
      // (its south end a face too, rising from leg 3's ground 2 m south of its first row)
      const south = at(x, F.wall.z0 - 2) + F.k * (z - (F.wall.z0 - 2));
      raise(r * C + c, Math.min(F.surface + F.k * (x - eE + F.channel.under), cap, south));
    }
  }
  // THE CHANNEL: every vertex under the water's width, from 8 m north of the fall's lip to the spur's tip, at least `deep` m
  // under the surface — no footing in the water, no wading round the tip (the faces meet the water sheer)
  for (let r = row(F.channel.z0); r <= row(F.spur.z1); r++) {
    const z = Z(r);
    const rv = R.at(z);
    if (!rv) continue;
    for (let c = col(rv.x - rv.w / 2); c <= col(rv.x + rv.w / 2); c++) {
      const x = X(c);
      if (Math.abs(x - rv.x) > rv.w / 2 + 1e-6) continue;
      const i = r * C + c;
      if (H[i] > F.surface - F.channel.deep) set(i, F.surface - F.channel.deep);
    }
  }
  // (4) THE TARN: a bowl 0.55 m under its surface to r 4.5, its banks up to the surface at r 6, blended to the ground by r 8;
  // the brook's dry bed east of it filled to the floor beside it
  {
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
