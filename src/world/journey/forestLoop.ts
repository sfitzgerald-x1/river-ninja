// THE FOREST LOOP (the user: "re-route the snow road itself through the new forest loop, with the old shortcut closed by
// bamboo"; the lead's ruling (A): a ROAD-LEVEL closure — the loop is the road; the forest floor stays open bamboo, so a player
// who pushes through the canes off the road can skip ambushes 4 and 5 and their six kills, as he can leave the road anywhere
// in this forest). Journey only.
//  - the terrain coder grades the loop LATE and exports `LEG4_ROAD_LOOPED` (`LEG4_ROAD`'s pieces, `snow-road-3` replaced by
//    the loop); leg 4's own builder keeps placing F1–F3, their canes and thickets on `LEG4_ROAD` exactly as on main, so leg
//    4's own lists — solids, decor, zones, enemies — are untouched; only F3's HIDES move (a named move, ids kept: the loop's
//    outbound leg now runs 3.8–6.9 m from where they hid), to the loop's outer side;
//  - everything new is THIS structure, carried on leg 4's `late` (applied after everything the build adds: no id on main
//    moves) with explicit ninja / group bases: ambushes F4 (the bench) and F5 (the return leg), 3 phantoms each, with today's
//    phantom behaviour; the PALISADE across the old stretch; dense canes and thickets along the loop's new verges and over the
//    old stretch behind the palisade; the clears that open the loop's corridor through leg 4's old canes and thickets.
import type { Vec3 } from '../../core/math';
import { box3, yawOf } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { MAX_WALK_SLOPE_DEG, type Level } from '../../core/contract';
import { Heightfield } from '../../core/terrain';
import { chainArc, chainAt, chainOf } from '../shrines';
import { LEG4_ROAD_LOOP, LEG4_LOOP_SHELF } from '../relief.draft';
import { beforeRunGapCrease } from '../relief';
import { Parts } from './kit';
import { feet, fightGround } from './leg2';
import type { JourneyCtx, LegStructures, SquadSpec } from './types';
import type { PostStretchJob } from '../ascent/journey';
import type { StretchRecord } from '../stretch';
import { ARCHER } from '../../mechanics/shared/tuning';

/** TEST-ONLY: force a forest ambush's OMISSION ('F3', 'F4', 'F5') — to pin that an omitted squad's ids and group are reserved
 *  (Sol's review of #428). Empty in the game. F3 is omitted where its re-placement is decided (leg 4); F4 / F5 after their
 *  search (so the others' placements are unchanged). */
export const FOREST_FORCE_OMIT: { keys: Set<string> } = { keys: new Set() };

export const FOREST_LOOP = {
  /** the ids a `late` structure needs (explicit: nothing built before it renumbers) */
  ninja: 2310,
  group: 301,
  /** F4 (the bench), F5 (the return leg) */
  sizes: [3, 3],
  /** the loop's road: 4 m wide (half 2); its corridor cleared of leg 4's canes and thickets to the edge + 0.8 */
  half: 2,
  corridor: 2.8,
  /** a trigger catches a player anywhere across the road and 2 m either side (r = half + 2) */
  radius: 4,
  /** the lead's rules: a trigger ≥ 15 m from every other group's post; its edge ≥ 6 m short of its own hides (as the
   *  builder: ≥ 6.2); fight grounds ≥ 25.5 m of road apart; F5 ≥ 25 m from the Village shrine (the builder's 30.5 kept) */
  otherPosts: 15,
  /** F3's hides re-placed: lateral offsets off the loop, kept ≥ `hideRoad` from every part of the loop's road */
  hideRoad: 10,
  /** F4 / F5's hides: ≥ the builder's lateral offsets (10.5 …) off their own stretch, and ≥ `hideOther` from every other part
   *  of the loop (the loop's interior is ≈ 18 m across; the bench's outer side is the terrain coder's sheer face) */
  hideOther: 8,
  /** the lead's ruling (A): an F4 / F5 trigger ≥ 24 m from every other group's posts (the journey's rule is 15) */
  triggerPosts: 24,
  /** THE NO-DROP RULE (the lead's, after the fighter bench died at F4 over the run gap): a road ambush's fight ground has no
   *  standable ground more than `drop.depth` m lower within `drop.reach` m in plan of the trigger's disc or of any hide */
  drop: { depth: 2, reach: 10, margin: 0.2 }, // (placement aims `margin` under the rule's depth — Sol's review)
  /** F4 / F5's hides: `hideBeyond` m past the trigger's edge at most (the lead: 6–15), and their rise point ≥ `cutClear` m
   *  from the bench shelf's cut faces (its west and south edges) */
  hideBeyond: 15,
  cutClear: 3,
  /** F4 / F5 (trigger and hides) from the Village shrine: the lead's ≥ 25 m for the loop (the game's own rule asks a trigger's
   *  radius + 4 m; F1–F3 keep the builder's 30.5 as on main) */
  shrineClear: 25,
  /** THE PALISADE: across the old stretch's graded width (4 m) and `wing` m into the canes each side; its top out of reach
   *  by the lip rule for the real player with Phase (the highest standable ground within 10 m + Phase's lip 6.70 + 1.5) */
  palisade: { wing: 3.6, thick: 0.6, lip: 6.7, slack: 1.5 },
} as const;

/** THE LOOP's LINE: the terrain coder's `LEG4_ROAD_LOOP` (graded late; `LEG4_ROAD_LOOPED` is the snow road with it). */
export const LOOP_LINE: [number, number, number][] = LEG4_ROAD_LOOP.points.map(([x, y, z]) => [x, y, z]);

type Hide = { x: number; z: number; yaw: number };
/** a hide's grove: its eight canes round the hide (offsets in m) */
const GROVE_CANES: readonly (readonly [number, number])[] = [[-1.6, -1.2], [1.5, -1.5], [-1.3, 1.6], [1.4, 1.2], [0, -2.1], [-2.1, 0.2], [2.1, -0.1], [0.2, 2.1]];
const lat = (yaw: number) => ({ x: Math.cos(yaw), z: -Math.sin(yaw) });

/**
 * F3's hides re-placed on the loop (a NAMED move, ids kept: the squad's members keep their order). Its trigger stays (on the
 * loop). Each hide: `along` m past the trigger on the loop, on the side away from the loop's other legs, the first lateral
 * offset that is walkable, dry, ≥ `hideRoad` from every part of the loop's road, ≥ 6.2 m beyond the trigger's edge, ahead of
 * it, ≥ 2.5 m from the others. Returns the old and new posts (for the statement).
 */
export function relocateF3(ctx: JourneyCtx, sq: SquadSpec, loopRoad: Vec3[], F: { along: readonly number[]; lateral: readonly number[] }): { from: { x: number; z: number }[]; to: Hide[] } | null {
  const P = new Parts(ctx.terrain, 4, 0);
  const th = (x: number, z: number) => P.hf.height(x, z);
  const phys = new PhysicsWorld({ terrain: ctx.terrain, solids: [], zones: [], rivers: [...ctx.ground.rivers] } as unknown as Level);
  const ch = chainOf(loopRoad);
  const at = sq.members[0].ambush!.at;
  const t = chainArc(ch, at.x, at.z).s;
  const R = sq.members[0].ambush!.radius;
  const flat = (x: number, z: number) => Math.max(...[[0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]].map(([dx, dz]) => Math.abs(th(x + dx, z + dz) - th(x, z)))) <= 0.35;
  const from = sq.members.map((m) => ({ x: m.pos.x, z: m.pos.z }));
  const to: Hide[] = [];
  for (let m = 0; m < sq.members.length; m++) {
    let got: Hide | null = null;
    // (`along` m past the trigger as the builder places them, or further along the loop — up to 12 m — where its side is
    // clear of the road's other legs)
    for (let u = F.along[m]; u <= F.along[m] + 12 && !got; u += 0.6) {
    const q = chainAt(ch, t + u);
    const L = lat(q.yaw);
    for (const side of [1, -1])
      for (const off of [...F.lateral, 18, 20]) {
        if (got) break;
        const x = q.x + L.x * side * off;
        const z = q.z + L.z * side * off;
        if (chainArc(ch, x, z).d < FOREST_LOOP.hideRoad || Math.hypot(x - at.x, z - at.z) - R < 6.2 || chainArc(ch, x, z).s <= t + 0.5) continue;
        if (!flat(x, z) || phys.waterAt(x, z) || to.some((h) => Math.hypot(h.x - x, h.z - z) < 2.5)) continue;
        // (the no-drop rule, as for F4 / F5 — the seed sweep found three seeds where a re-placed hide stood over a 2.0–2.1 m
        // drop; on seeds 1–3 the first candidate already passes, so nothing there moves)
        if (dropWithin(P.hf, x, z, 0, FOREST_LOOP.drop.reach, th(x, z)).drop > FOREST_LOOP.drop.depth - FOREST_LOOP.drop.margin) continue;
        got = { x, z, yaw: yawOf({ x: at.x - x, y: 0, z: at.z - z }) };
      }
    }
    // (no place for this hide under the rules: F3 cannot be re-placed on this seed — the caller omits it and records it;
    // nothing is mutated here)
    if (!got) return null;
    to.push(got);
  }
  sq.members.forEach((mb, i) => {
    mb.pos = feet(th, to[i].x, to[i].z);
    mb.yaw = to[i].yaw;
  });
  return { from, to };
}

/** THE NO-DROP RULE (the lead's, for the forest loop and the fortress's garrison): the deepest drop (m) below `ref` of any
 *  STANDABLE ground (slope ≤ the walk limit) within `reach` m in plan of a disc of `radius` m at (x, z) — sampled every 0.5 m.
 *  A road ambush's fight ground fails it at > 2 m within 10 m (from the trigger's disc and from each hide's rise point). */
/** THE NO-DROP RULE's measure: the deepest STANDABLE ground (the heightfield's own normal within the physics walk limit,
 *  MAX_WALK_SLOPE_DEG) below `ref` within `reach` m in plan of a disc of `radius` round (x, z). Exact to the heightfield on a
 *  global 0.1 m grid (Sol's review: a 0.5 m grid missed ground between its samples); standable heights cached in 10 m tiles
 *  per heightfield, so the placement search can afford it. */
const STAND_STEP = 0.1;
const TILE = 100; // cells a tile side (10 m)
const STAND_NY = Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180);
type HF = Pick<Heightfield, 'height' | 'normal'>;
const standCache = new WeakMap<HF, Map<string, Float32Array>>();
function standTile(hf: HF, tx: number, tz: number): Float32Array {
  let m = standCache.get(hf);
  if (!m) standCache.set(hf, (m = new Map()));
  const key = `${tx},${tz}`;
  let t = m.get(key);
  if (!t) {
    t = new Float32Array(TILE * TILE);
    for (let j = 0; j < TILE; j++)
      for (let i = 0; i < TILE; i++) {
        const x = (tx * TILE + i) * STAND_STEP, z = (tz * TILE + j) * STAND_STEP;
        t[j * TILE + i] = hf.normal(x, z).y >= STAND_NY ? hf.height(x, z) : Number.POSITIVE_INFINITY;
      }
    m.set(key, t);
  }
  return t;
}
export function dropWithin(hf: HF, x: number, z: number, radius: number, reach: number, ref: number): { drop: number; at: { x: number; z: number } | null } {
  let worst = { drop: 0, at: null as { x: number; z: number } | null };
  const R = radius + reach;
  const i0 = Math.ceil((x - R) / STAND_STEP), i1 = Math.floor((x + R) / STAND_STEP);
  const j0 = Math.ceil((z - R) / STAND_STEP), j1 = Math.floor((z + R) / STAND_STEP);
  for (let j = j0; j <= j1; j++) {
    const pz = j * STAND_STEP, dz = pz - z;
    const w = R * R - dz * dz;
    if (w < 0) continue;
    const half = Math.sqrt(w);
    const a = Math.max(i0, Math.ceil((x - half) / STAND_STEP)), b = Math.min(i1, Math.floor((x + half) / STAND_STEP));
    const tz = Math.floor(j / TILE), rj = j - tz * TILE;
    for (let i = a; i <= b; ) {
      const tx = Math.floor(i / TILE);
      const t = standTile(hf, tx, tz);
      const last = Math.min(b, tx * TILE + TILE - 1);
      for (; i <= last; i++) {
        const d = ref - t[rj * TILE + (i - tx * TILE)];
        if (d > worst.drop) worst = { drop: d, at: { x: i * STAND_STEP, z: pz } };
      }
    }
  }
  return worst;
}

/** F4 / F5's hides: every lateral offset 8.5 … 16.5 m (0.5 m apart) off the road — the bench shelf, narrowed by its 3 m
 *  keep-off from the cut faces, is missed by the builder's five fixed offsets */
const LOOP_LATERAL = Array.from({ length: 17 }, (_, i) => 8.5 + i * 0.5);

/** The loop's structure: F4 and F5, the palisade, the canes and thickets along the loop, the corridor's clears. `leg4` is
 *  leg 4's own structures (its squads and fight grounds, F3 already re-placed); `loopRoad` the snow road with the loop. */
export function journeyForestLoop(
  ctx: JourneyCtx,
  leg4: LegStructures,
  loopRoad: Vec3[],
  oldStretch: Vec3[],
  S: { shrine: { x: number; z: number }; along: readonly number[]; lateral: readonly number[]; spacing: number; shrineClear: number; fightGrade: number; cane: { along: number; across: number; depth: number } },
): LegStructures {
  const C = FOREST_LOOP;
  // (THE STRETCH: F5's hides that its first cut carries north are re-placed after it — the post-stretch phase)
  if (!(leg4.postStretch ?? []).includes(forestLoopAfterStretch)) (leg4.postStretch ??= []).push(forestLoopAfterStretch);
  // (the run gap's crease fix — six vertices at z 606, seed 1 — is invisible to the search: F4 / F5 as on main)
  const P = new Parts(beforeRunGapCrease(ctx.terrain), 4, C.group);
  const th = (x: number, z: number) => P.hf.height(x, z);
  const phys = new PhysicsWorld({ terrain: ctx.terrain, solids: [], zones: [], rivers: [...ctx.ground.rivers] } as unknown as Level);
  const ch = chainOf(loopRoad);
  const dry = (x: number, z: number) => !phys.waterAt(x, z);
  const flat = (x: number, z: number, tol: number) => Math.max(...[[0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]].map(([dx, dz]) => Math.abs(th(x + dx, z + dz) - th(x, z)))) <= tol;
  // every other group's posts (leg 4's squads, F3's new hides among them) and its fight squares
  const otherPosts = leg4.squads.flatMap((sq) => sq.members.map((m) => ({ x: m.pos.x, z: m.pos.z })));
  const otherFights = leg4.checks.fights.map((f) => ({ x: f.x, z: f.z }));
  // the ground's solids (the ditch's walls, the rocks): no fight square may hold one
  const groundSolids = ctx.ground.solids.filter((q) => q.box.max.y - q.box.min.y > 0.3);
  const solidIn = (x: number, z: number, h: number) => groundSolids.some((q) => q.box.max.x > x - h && q.box.min.x < x + h && q.box.max.z > z - h && q.box.min.z < z + h);
  // (the WIDENED pass only — a seed where the first finds no place: a solid the fight square's own clear removes (`fightGround`:
  // trunks centred within 7 m, the terrain's round scenery boulders centred within 8 m) does not block the square — it is gone
  // once the square is built. No rule relaxed: the ditch's walls, outcrops and every other solid still block.)
  const clearedBySquare = (q: (typeof groundSolids)[number], x: number, z: number) => {
    const cx = (q.box.min.x + q.box.max.x) / 2;
    const cz = (q.box.min.z + q.box.max.z) / 2;
    if (q.tag === 'trunk') return Math.abs(cx - x) <= 7 && Math.abs(cz - z) <= 7;
    if (q.tag === 'rock' && q.shape === 'cylinder') return Math.abs(cx - x) <= 8 && Math.abs(cz - z) <= 8;
    return false;
  };
  const solidInWide = (x: number, z: number, h: number) => groundSolids.some((q) => !clearedBySquare(q, x, z) && q.box.max.x > x - h && q.box.min.x < x + h && q.box.max.z > z - h && q.box.min.z < z + h);
  // where the search starts: past F3's hides on the loop
  const f3 = leg4.squads.find((sq) => sq.key === 'F3');
  let s = f3 ? chainArc(ch, f3.members[0].ambush!.at.x, f3.members[0].ambush!.at.z).s : 0;
  // (the loop's END — where it meets the brook's bridge — not the leg's: F4, F5, the canes and the clears stay on the loop)
  const end = chainArc(ch, LOOP_LINE[LOOP_LINE.length - 1][0], LOOP_LINE[LOOP_LINE.length - 1][2]).s;
  // INSIDE THE LOOP (the lead's ruling (A): every F4 / F5 hide stands outside it): the loop's own line closed into a polygon
  const poly = LOOP_LINE.map(([x, , z]) => ({ x, z }));
  const insideLoop = (x: number, z: number) => {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i];
      const b = poly[j];
      if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
    }
    return inside;
  };
  // the loop's centre (its own points' mean): which side of the road is the loop's outside
  const mid = { x: LOOP_LINE.reduce((a, p) => a + p[0], 0) / LOOP_LINE.length, z: LOOP_LINE.reduce((a, p) => a + p[2], 0) / LOOP_LINE.length };
  const fights: { x: number; z: number }[] = [];
  const placedAll: { key: string; at: Vec3; hides: Hide[] }[] = [];
  // EACH GROUP ITS OWN STRETCH (the lead's no-drop rule leaves F4 only the bench, F5 only the return leg's west part — its
  // east part is within 24 m of the village's posts): F4 within 6 m of the bench corner (the shelf's mouth), its hides ON
  // THE SHELF (the lead's ruling (A)); F5 from there to the loop's end.
  const sBench = chainArc(ch, LOOP_LINE[4][0], LOOP_LINE[4][2]).s;
  const windows: [number, number][] = [
    // (F4 at the shelf's mouth on every seed — the lead: west onto the bench, away from the run gap; the gap exists only on
    // seed 1, but F4 stands in the same place on all three)
    [Math.max(s + 0.5, sBench - 6), sBench + 6],
    [sBench + 6, end - 2],
  ];
  const chosen: { k: number; placed: { at: Vec3; hides: Hide[]; fight: { x: number; z: number } } }[] = [];
  for (const k of [0, 1]) {
    const size = C.sizes[k];
    let placed: { at: Vec3; hides: Hide[]; fight: { x: number; z: number } } | null = null;
    let pass = 0;
    const why: string[] = [];
    // TWO PASSES IN A FIXED ORDER (the lead: the builder never throws for a placement it cannot make): the rules as built (seeds
    // 1–3 place here, byte-identical), then — only where that finds nothing — the widened fight-square test above; still none:
    // the group is OMITTED on that seed and recorded (`checks.forestOmitted`), never placed in breach of a rule
    for (const wide of [false, true]) {
    if (placed) break;
    pass++;
    for (let t = windows[k][0]; t <= windows[k][1] && !placed; t += 0.5) {
      const a = chainAt(ch, t);
      if (Math.hypot(a.x - S.shrine.x, a.z - S.shrine.z) < C.shrineClear || !dry(a.x, a.z)) { why.push(`${t} shrine/wet`); continue; }
      // the trigger: ≥ 15 m from every other group's post (and the ones placed here)
      const posts = [...otherPosts, ...placedAll.flatMap((p) => p.hides)];
      if (posts.some((p) => Math.hypot(p.x - a.x, p.z - a.z) < C.triggerPosts)) { why.push(`${t} post<24`); continue; }
      if (dropWithin(P.hf, a.x, a.z, C.radius, C.drop.reach, th(a.x, a.z)).drop > C.drop.depth - C.drop.margin) { why.push(`${t} drop`); continue; }
      const hides: Hide[] = [];
      for (let m = 0; m < size; m++) {
        let got: Hide | null = null;
        // (`along` m past the trigger as the builder places them, or further along — up to 12 m, as F3's re-placement — where
        // the loop turns: at a corner a hide's nearest road point is the leg already walked)
        for (let u = S.along[m]; u <= S.along[m] + 12 && !got; u += 0.6) {
        const q = chainAt(ch, t + u);
        const L = lat(q.yaw);
        // (the loop's OUTSIDE first — the side farther from the loop's centre — so a group's hides never stand inside the
        // loop beside the next group's stretch; the inside only where the outside has no place)
        const outward = Math.hypot(q.x + L.x - mid.x, q.z + L.z - mid.z) >= Math.hypot(q.x - L.x - mid.x, q.z - L.z - mid.z) ? 1 : -1;
        for (const side of [outward, -outward])
          for (const off of LOOP_LATERAL) {
            if (got) break;
            const x = q.x + L.x * side * off;
            const z = q.z + L.z * side * off;
            const d = Math.hypot(x - a.x, z - a.z) - C.radius;
            const ahead = chainArc(ch, x, z).s > t + 0.5;
            // (a hide ≥ 15 m from every OTHER group's trigger, too: no two groups' fights can merge)
            const nearTrigger = [...leg4.squads.map((sq) => sq.members[0].ambush?.at).filter((v): v is Vec3 => !!v), ...placedAll.map((p) => p.at)].some((v) => Math.hypot(v.x - x, v.z - z) < C.otherPosts);
            const nearFight = fights.some((f) => Math.hypot(f.x - x, f.z - z) < S.spacing);
            const shelf = LEG4_LOOP_SHELF;
            const nearCut = !!shelf && x >= shelf.x0 - 1e-6 && x <= shelf.x1 + 1e-6 && z >= shelf.z0 - 1e-6 && z <= shelf.z1 + 1e-6 && (x - shelf.x0 < C.cutClear || z - shelf.z0 < C.cutClear);
            const dropBad = () => dropWithin(P.hf, x, z, 0, C.drop.reach, th(x, z)).drop > C.drop.depth - C.drop.margin;
            // (F4's hides on the bench's shelf — the lead's ruling (A) — 3 m off its cut faces)
            const offShelf = k === 0 && !!shelf && !(x >= shelf.x0 + C.cutClear && x <= shelf.x1 && z >= shelf.z0 + C.cutClear && z <= shelf.z1);
            // (F4's shelf hides stand ≥ 8 m off the road wherever they project onto it: a walker never passes them close
            // before the trigger at the shelf's mouth, so the builder's `ahead` rule is not theirs)
            if (d >= 6.2 && d <= C.hideBeyond && !nearCut && !offShelf && (ahead || k === 0) && !nearTrigger && !nearFight && !insideLoop(x, z) && chainArc(ch, x, z).d >= C.hideOther && flat(x, z, 0.35) && dry(x, z) && Math.hypot(x - S.shrine.x, z - S.shrine.z) >= C.shrineClear && hides.every((h) => Math.hypot(h.x - x, h.z - z) >= 2.5) && !dropBad())
              got = { x, z, yaw: yawOf({ x: a.x - x, y: 0, z: a.z - z }) };
          }
        }
        if (!got) break;
        hides.push(got);
      }
      // F4: ITS HIDES ON THE SHELF (the lead's ruling (A)) — searched on the shelf itself (0.5 m grid, 3 m off its cut faces),
      // under the same rules: 6.2–15 m beyond the trigger's edge, ≥ 8 m from every part of the loop road, flat, dry, no drop,
      // ≥ 15 m from every other group's trigger, ≥ 25.5 m from every placed fight ground, ≥ 2.5 m apart — the nearest to the
      // trigger first (the road-offset search above runs north up the bench past the corner, never onto the shelf)
      if (k === 0 && LEG4_LOOP_SHELF && hides.length !== size) {
        const sh = LEG4_LOOP_SHELF;
        const others = [...leg4.squads.map((sq) => sq.members[0].ambush?.at).filter((v): v is Vec3 => !!v), ...placedAll.map((p) => p.at)];
        const cands: { x: number; z: number; r: number }[] = [];
        for (let x = sh.x0 + C.cutClear; x <= sh.x1 + 1e-9; x += 0.5)
          for (let z = sh.z0 + C.cutClear; z <= sh.z1 + 1e-9; z += 0.5) {
            const dd = Math.hypot(x - a.x, z - a.z) - C.radius;
            if (dd < 6.2 || dd > C.hideBeyond) continue;
            if (chainArc(ch, x, z).d < C.hideOther || insideLoop(x, z) || !flat(x, z, 0.35) || !dry(x, z)) continue;
            if (others.some((v) => Math.hypot(v.x - x, v.z - z) < C.otherPosts) || fights.some((f) => Math.hypot(f.x - x, f.z - z) < S.spacing)) continue;
            if (Math.hypot(x - S.shrine.x, z - S.shrine.z) < C.shrineClear) continue;
            if (dropWithin(P.hf, x, z, 0, C.drop.reach, th(x, z)).drop > C.drop.depth - C.drop.margin) continue;
            cands.push({ x, z, r: dd });
          }
        cands.sort((p, q) => p.r - q.r);
        hides.length = 0;
        for (const c of cands) {
          if (hides.length === size) break;
          if (hides.every((h) => Math.hypot(h.x - c.x, h.z - c.z) >= 2.5)) hides.push({ x: c.x, z: c.z, yaw: yawOf({ x: a.x - c.x, y: 0, z: a.z - c.z }) });
        }
      }
      if (hides.length !== size) { why.push(`${t} hide${hides.length}`); continue; }
      // the fight: the levellest 12 × 12 m square on the road between the trigger and the hides, ≤ the grade, holding no
      // solid, ≥ 25.5 m from every other fight ground
      let fight: { x: number; z: number; grade: number } | null = null;
      for (let u = -2; u <= 8; u += 1) {
        const c = chainAt(ch, t + u);
        // (the lead's rule: the fight ground ≥ `spacing` from every OTHER group's posts; and it holds no ground solid)
        if ((wide ? solidInWide : solidIn)(c.x, c.z, 6.5) || [...otherPosts, ...placedAll.flatMap((p) => p.hides)].some((p) => Math.hypot(p.x - c.x, p.z - c.z) < S.spacing)) continue;
        let g = 0;
        for (let x = c.x - 5; x <= c.x + 5 && g <= S.fightGrade; x += 0.5) for (let z = c.z - 5; z <= c.z + 5; z += 0.5) g = Math.max(g, Math.hypot(th(x + 0.5, z) - th(x, z), th(x, z + 0.5) - th(x, z)) / 0.5);
        if (g <= S.fightGrade && (!fight || g < fight.grade)) fight = { x: c.x, z: c.z, grade: g };
      }
      if (!fight) { why.push(`${t} fight`); continue; }
      placed = { at: { x: a.x, y: th(a.x, a.z), z: a.z }, hides, fight };
    }
    }
    if (!placed) {
      const first = windows[k][0];
      const bins = new Map<string, Map<string, number>>();
      for (const w of why) { const [t, r] = [Number(w.split(' ')[0]), w.split(' ').slice(1).join(' ')]; const q = chainAt(ch, t); const key = `${Math.floor(t / 5) * 5} (${q.x.toFixed(0)},${q.z.toFixed(0)})`; const m = bins.get(key) ?? new Map(); m.set(r, (m.get(r) ?? 0) + 1); bins.set(key, m); }
      // (the reasons by stretch, kept for the report — the group is omitted on this seed, never thrown)
      (P.out.checks.forestOmitted ??= []).push({ key: `F${4 + k}`, why: `no place on its stretch (${first.toFixed(1)}…${windows[k][1].toFixed(1)}) under the rules, either pass; ${[...bins].map(([b, m]) => `${b}: ${[...m].map(([r, n]) => `${r}×${n}`).join(' ')}`).slice(0, 6).join('; ')}` });
      continue;
    }
    fights.push(placed.fight);
    placedAll.push({ key: `F${4 + k}`, at: placed.at, hides: placed.hides });
    (P.out.checks.forestPlaced ??= []).push({ key: `F${4 + k}`, pass });
    chosen.push({ k, placed });
  }
  // (applied in road order: F4 first; an OMITTED one keeps its group number and id slots, reserved at its place)
  for (const k of [0, 1]) {
    const placed = FOREST_FORCE_OMIT.keys.has(`F${4 + k}`) ? undefined : chosen.find((c) => c.k === k)?.placed;
    const key = `F${4 + k}`;
    if (!placed) { (P.out.omittedSquads ??= []).push({ at: P.out.squads.length, size: C.sizes[k], key }); continue; }
    fightGround(P, key, [placed.fight.x, placed.fight.z], true);
    P.out.squads.push({ key, members: placed.hides.map((h) => ({ kind: 'ninja' as const, class: 'phantom' as const, pos: feet(th, h.x, h.z), yaw: h.yaw, ambush: { at: placed.at, radius: C.radius } })) });
  }
  // every hide's own grove (F3's new hides, F4's, F5's): a 5 × 5 m thicket and canes round it
  const groves = [...(f3?.members.map((m) => ({ x: m.pos.x, z: m.pos.z })) ?? []), ...placedAll.flatMap((p) => p.hides)];
  for (const h of groves) {
    const g = P.range(h.x - 2.5, h.z - 2.5, h.x + 2.5, h.z + 2.5);
    P.out.zones.push({ kind: 'thicket', box: box3(h.x - 2.5, g.min - 0.05, h.z - 2.5, h.x + 2.5, g.max + 3, h.z + 2.5), tag: 'assassin-thicket' });
    for (const [dx, dz] of GROVE_CANES) P.decor('bamboo', h.x + dx, h.z + dz, { tag: 'cane forest' });
  }

  // THE CORRIDOR: leg 4's old canes and thickets on the loop's road (to its edge + 0.8) go — a clear every metre along the
  // loop where it leaves the old road
  const oldCh = chainOf(oldStretch.length > 1 ? oldStretch : loopRoad);
  const loopStart = chainArc(ch, LOOP_LINE[1][0], LOOP_LINE[1][2]).s;
  for (let t = loopStart; t <= end; t += 1) {
    const q = chainAt(ch, t);
    const r = C.corridor;
    P.clear(q.x - r, q.z - r, q.x + r, q.z + r, { trees: true, undergrowth: false, zones: true });
  }

  // THE PALISADE across the old stretch (the old `snow-road-3` beyond the loop's turn-off): its graded 4 m and `wing` m into
  // the canes each side, square to the stretch, just past F3's fight square; its top out of reach by the lip rule
  // (the final loop's return leg rejoins the old road at z ≈ 617, so the shortcut left is the old road's CONNECTOR from the
  // loop's turn-off north to the return leg — ≈ 8 m between two loop legs ≈ 9 m apart. The palisade crosses it east–west
  // where it is farthest from both legs; its wings run up to `wing` m each side while every point of it stays ≥ 1.5 m beyond
  // the loop road's edge; F3's fight square, which covered the connector, moves south to clear it — a NAMED move, its
  // 12 × 12 m kept)
  const conn = [oldStretch[0], oldStretch[1]];
  let best = { d: -1, x: 0, z: 0 };
  for (let k = 0; k <= 80; k++) {
    const x = conn[0].x + ((conn[1].x - conn[0].x) * k) / 80;
    const z = conn[0].z + ((conn[1].z - conn[0].z) * k) / 80;
    const d = chainArc(ch, x, z).d;
    if (d > best.d) best = { d, x, z };
  }
  const zc = Math.round(best.z * 100) / 100;
  const xc = best.x;
  const z0p = zc - C.palisade.thick / 2;
  const z1p = zc + C.palisade.thick / 2;
  const clearAt = (x: number) => Math.min(chainArc(ch, x, z0p).d, chainArc(ch, x, z1p).d) - C.half;
  let xw = xc;
  while (xw - 0.1 >= xc - C.half - C.palisade.wing && clearAt(xw - 0.1) >= 1.5) xw -= 0.1;
  let xe = xc;
  while (xe + 0.1 <= xc + C.half + C.palisade.wing && clearAt(xe + 0.1) >= 1.5) xe += 0.1;
  if (xw > xc - C.half || xe < xc + C.half) throw new Error(`forest loop: the palisade at z ${zc} cannot span the old road's 4 m (x ${xw.toFixed(2)} … ${xe.toFixed(2)}) and keep 1.5 m off the loop`);
  const box0 = { x0: Math.round(xw * 100) / 100, x1: Math.round(xe * 100) / 100, z0: z0p, z1: z1p };
  const pal = { x: xc, z: zc, yaw: 0 };
  const across = true;
  // F3's fight square: its north edge 0.05 m south of the palisade
  const fight3 = leg4.checks.fights.find((f) => f.key === 'F3');
  if (fight3 && fight3.z + 6 > box0.z0 - 0.05) {
    const from = { x: fight3.x, z: fight3.z };
    fight3.z = Math.round((box0.z0 - 0.05 - 6) * 100) / 100;
    P.clear(fight3.x - 7, fight3.z - 7, fight3.x + 7, fight3.z + 7, { trees: true, undergrowth: false, zones: false });
    P.clear(fight3.x - 8, fight3.z - 8, fight3.x + 8, fight3.z + 8, { trees: false, undergrowth: false, zones: false, rocks: true });
    P.out.checks.f3FightMoved = { from, to: { x: fight3.x, z: fight3.z } };
  }
  // the highest standable ground within 10 m (terrain, sampled every 0.5 m) + Phase's lip + the slack
  let gMax = -Infinity;
  let gMin = Infinity;
  for (let x = box0.x0 - 10; x <= box0.x1 + 10; x += 0.5)
    for (let z = box0.z0 - 10; z <= box0.z1 + 10; z += 0.5) {
      const dx = Math.max(box0.x0 - x, 0, x - box0.x1);
      const dz = Math.max(box0.z0 - z, 0, z - box0.z1);
      if (Math.hypot(dx, dz) <= 10) gMax = Math.max(gMax, th(x, z));
    }
  for (let x = box0.x0; x <= box0.x1; x += 0.5) for (let z = box0.z0; z <= box0.z1; z += 0.5) gMin = Math.min(gMin, th(x, z));
  const top = Math.round((gMax + C.palisade.lip + C.palisade.slack) * 100) / 100;
  // three boxes (the west wing, the road's span, the east wing), touching, one face per side, no ledge
  const thirds = across ? [box0.x0, box0.x0 + C.palisade.wing, box0.x1 - C.palisade.wing, box0.x1] : [box0.z0, box0.z0 + C.palisade.wing, box0.z1 - C.palisade.wing, box0.z1];
  for (let i = 0; i < 3; i++) {
    const b = across ? box3(thirds[i], gMin - 0.4, box0.z0, thirds[i + 1], top, box0.z1) : box3(box0.x0, gMin - 0.4, thirds[i], box0.x1, top, thirds[i + 1]);
    P.solid(b, 'wood', { tag: 'forest-palisade', key: `forest-palisade-${i}` });
  }
  P.out.checks.palisade = { box: box3(box0.x0, gMin - 0.4, box0.z0, box0.x1, top, box0.z1), groundMax: gMax, top };

  // THE CANES along the loop's new verges (as leg 4's builder: ≈ 1.6 m along × 1.5 m across, from the road's edge + 0.8 to
  // 7.5 m out), and over the old stretch behind the palisade; off the road, the fight squares, the clearings' fights, the
  // water, the shrine; a thicket over every 4 × 4 m cell they fill (≥ 3 canes), merged along x
  const allFights = [...otherFights, ...fights];
  const inFight = (x: number, z: number) => allFights.some((f) => Math.abs(x - f.x) < 6.5 && Math.abs(z - f.z) < 6.5);
  const onPalisade = (x: number, z: number) => x > box0.x0 - 0.6 && x < box0.x1 + 0.6 && z > box0.z0 - 0.6 && z < box0.z1 + 0.6;
  const cells = new Map<string, { i: number; j: number; n: number }>();
  let n = 0;
  const cane = (x: number, z: number) => {
    if (chainArc(ch, x, z).d < C.half + 0.2 || inFight(x, z) || !dry(x, z) || !flat(x, z, 0.9) || onPalisade(x, z)) return;
    if (Math.hypot(x - S.shrine.x, z - S.shrine.z) < 8) return;
    P.decor('bamboo', x, z, { tag: 'cane forest' });
    n++;
    const ci = Math.floor(x / 4);
    const cj = Math.floor(z / 4);
    const c = cells.get(`${ci},${cj}`) ?? { i: ci, j: cj, n: 0 };
    c.n++;
    cells.set(`${ci},${cj}`, c);
  };
  const jit = (a: number, b: number) => ((Math.sin(a * 12.9898 + b * 78.233) * 43758.5453) % 1) * 0.5;
  for (let t = loopStart; t <= end; t += S.cane.along) {
    const q = chainAt(ch, t);
    const L2 = lat(q.yaw);
    for (const side of [1, -1])
      for (let off = C.half + 0.8; off <= C.half + S.cane.depth; off += S.cane.across) cane(q.x + L2.x * side * off + jit(t, off), q.z + L2.z * side * off + jit(off, t));
  }
  // the old stretch behind the palisade: canes across its whole graded width (it reads as forest, not road)
  const palS = chainArc(oldCh, pal.x, pal.z).s;
  const oldEnd = chainArc(oldCh, oldStretch[oldStretch.length - 1].x, oldStretch[oldStretch.length - 1].z).s;
  for (let t = palS + 1; t <= oldEnd; t += S.cane.along) {
    const q = chainAt(oldCh, t);
    const L2 = lat(q.yaw);
    for (let off = -C.half; off <= C.half; off += S.cane.across) cane(q.x + L2.x * off + jit(t, off), q.z + L2.z * off + jit(off, t));
  }
  const ok = [...cells.values()].filter((c) => c.n >= 3 && chainArc(ch, c.i * 4 + 2, c.j * 4 + 2).d >= C.half + 2.5 && !inFight(c.i * 4 + 2, c.j * 4 + 2));
  const rows = new Map<number, number[]>();
  for (const c of ok) rows.set(c.j, [...(rows.get(c.j) ?? []), c.i]);
  for (const [j, is] of rows) {
    is.sort((a, b) => a - b);
    for (let k = 0; k < is.length; ) {
      let e = k;
      while (e + 1 < is.length && is[e + 1] === is[e] + 1) e++;
      const x0 = is[k] * 4;
      const x1 = (is[e] + 1) * 4;
      const g = P.range(x0, j * 4, x1, j * 4 + 4);
      P.out.zones.push({ kind: 'thicket', box: box3(x0, g.min - 0.05, j * 4, x1, g.max + 3, j * 4 + 4), tag: 'cane forest' });
      k = e + 1;
    }
  }
  // (the validator's walked line: the snow road with the loop)
  P.out.checks.road = loopRoad;
  P.out.checks.roadWidth = 4;
  P.out.checks.forest = { canes: n, ambushes: fights.length };
  // EVERY EMITTED HEIGHT ON THE FINAL GROUND (Sol's round 2 on #424): the pre-crease copy above only CHOOSES the spots; each
  // record's Y — canes and every decor item, posts, triggers — is re-grounded on the final terrain (its offset over the ground
  // kept). Off the crease's cells the two grounds agree and nothing changes.
  {
    const fin = new Heightfield(ctx.terrain);
    const shift = (x: number, z: number) => fin.height(x, z) - P.hf.height(x, z);
    const r3 = (v: number) => Math.round(v * 1000) / 1000;
    for (const d of P.out.decor) { const k = shift(d.pos.x, d.pos.z); if (k !== 0) d.pos.y = r3(d.pos.y + k); }
    for (const sq of P.out.squads)
      for (const m of sq.members) {
        const k = shift(m.pos.x, m.pos.z);
        if (k !== 0) m.pos = { ...m.pos, y: m.pos.y + k };
        if (m.ambush) { const ka = shift(m.ambush.at.x, m.ambush.at.z); if (ka !== 0) m.ambush = { ...m.ambush, at: { ...m.ambush.at, y: m.ambush.at.y + ka } }; }
      }
  }
  return P.out;
}

/** THE STRETCH's POST PHASE (the lead's ruling f455a486: the first cut stays at 632): F5's trigger stands south of the cut
 *  and its hides north of it, so the stretch carries the hides 44 m from their trigger. Each carried hide is RE-PLACED on the
 *  stretched ground beside its trigger, under the rules it was placed by: 6.2 … `hideBeyond` m beyond the trigger's edge,
 *  ≥ `hideOther` m from every piece of leg 4's road and outside the loop, flat, dry, no drop over `drop.depth` within
 *  `drop.reach`, ≥ `shrineClear` from every shrine, ≥ `otherPosts` from every other group's trigger and post, ≥ 2.5 m from its
 *  own group's other hides, never inside a solid — the nearest such point to where it stood before the stretch. Ids, group and
 *  trigger kept; each carried hide's grove (its thicket and eight canes) moves with it. A hide with no lawful place OMITS the
 *  group on that seed (recorded in `checks.forestOmitted`, never thrown). An unstretched level, or a seed whose F5 does not
 *  straddle the cut, is untouched. */
export const forestLoopAfterStretch: PostStretchJob = (level, parts, stretch) => {
  if (!stretch?.cuts.length) return;
  towerWatchAfterStretch(level, stretch);
  const C = FOREST_LOOP;
  const leg4 = parts.legs.find((l) => l?.leg === 4);
  if (!leg4) return;
  const homes = [leg4, ...(leg4.late ?? []).map((l) => l.structures)];
  const home = homes.find((h) => h.squads.some((q) => q.key === 'F5'));
  const sq = home?.squads.find((q) => q.key === 'F5');
  const at = sq?.members[0].ambush?.at;
  if (!home || !sq || !at) return;
  const c0 = stretch.cuts[0];
  const north = c0.z + c0.dz;
  const same = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.z - b.z) < 1e-6;
  const ours = level.spawns.enemies.filter((e) => e.ambush?.at && same(e.ambush.at, at));
  const carried = ours.filter((e) => e.pos.z >= north - 1e-6);
  if (!carried.length) return;
  const hf = new Heightfield(level.terrain);
  const th = (x: number, z: number) => hf.height(x, z);
  const phys = new PhysicsWorld({ terrain: level.terrain, solids: [], zones: [], rivers: [...level.rivers] } as unknown as Level);
  const flat = (x: number, z: number) => Math.max(...[[0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]].map(([dx, dz]) => Math.abs(th(x + dx, z + dz) - th(x, z)))) <= 0.35;
  // leg 4's road on the stretched level, and the loop's own line closed into a polygon
  const roads = (level.paths ?? []).filter((q) => q.leg === 4 && q.id.startsWith('snow-road'));
  const segD = (x: number, z: number) => {
    let d = Infinity;
    for (const r of roads)
      for (let i = 0; i + 1 < r.points.length; i++) {
        const a = r.points[i];
        const b = r.points[i + 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
        d = Math.min(d, Math.hypot(x - a.x - t * dx, z - a.z - t * dz));
      }
    return d;
  };
  const loop = roads.find((q) => q.id === 'snow-road-3')?.points ?? [];
  const insideLoop = (x: number, z: number) => {
    let c = false;
    for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
      const a = loop[i];
      const b = loop[j];
      if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) c = !c;
    }
    return c;
  };
  const others = level.spawns.enemies.filter((e) => !ours.includes(e));
  const otherTriggers = others.map((e) => e.ambush?.at).filter((v): v is Vec3 => !!v);
  const shrines = level.checkpoints.filter((c) => c.shrine);
  const tall = level.solids.filter((q) => q.box.max.y - q.box.min.y > 0.3);
  const inSolid = (x: number, z: number, y: number) => tall.some((q) => x > q.box.min.x - 0.4 && x < q.box.max.x + 0.4 && z > q.box.min.z - 0.4 && z < q.box.max.z + 0.4 && q.box.max.y > y + 0.2 && q.box.min.y < y + 1.8);
  const lawful = (x: number, z: number) => {
    const d = Math.hypot(x - at.x, z - at.z) - C.radius;
    if (d < 6.2 || d > C.hideBeyond) return false;
    if (segD(x, z) < C.hideOther || insideLoop(x, z) || !flat(x, z) || phys.waterAt(x, z)) return false;
    if (shrines.some((c) => Math.hypot(c.pos.x - x, c.pos.z - z) < C.shrineClear)) return false;
    if (otherTriggers.some((v) => Math.hypot(v.x - x, v.z - z) < C.otherPosts) || others.some((e) => Math.hypot(e.pos.x - x, e.pos.z - z) < C.otherPosts)) return false;
    if (dropWithin(hf, x, z, 0, C.drop.reach, th(x, z)).drop > C.drop.depth - C.drop.margin) return false;
    return !inSolid(x, z, th(x, z));
  };
  const kept = ours.filter((e) => !carried.includes(e)).map((e) => ({ x: e.pos.x, z: e.pos.z }));
  const R = C.radius + C.hideBeyond + 0.5;
  const cands: { x: number; z: number }[] = [];
  for (let x = Math.round(at.x - R); x <= at.x + R; x += 0.5) for (let z = Math.round(at.z - R); z <= at.z + R; z += 0.5) if (lawful(x, z)) cands.push({ x, z });
  const to: { x: number; z: number; yaw: number }[] = [];
  for (const e of carried) {
    const was = { x: e.pos.x, z: e.pos.z - c0.dz };
    // (its own spot first — where it stood before the stretch — so a seed keeps main's post wherever that is lawful)
    const best = [...(lawful(was.x, was.z) ? [was] : []), ...cands]
      .filter((c) => [...kept, ...to].every((h) => Math.hypot(h.x - c.x, h.z - c.z) >= 2.5))
      .sort((p, q) => Math.hypot(p.x - was.x, p.z - was.z) - Math.hypot(q.x - was.x, q.z - was.z))[0];
    if (!best) {
      // no lawful place: the group is omitted on this seed (its ids and group stay reserved: nothing else renumbers)
      level.spawns.enemies = level.spawns.enemies.filter((q) => !ours.includes(q));
      for (const q of ours) (stretch.replaced ??= []).push({ kind: 'enemy', id: q.id, by: BY, removed: true });
      (home.checks.forestOmitted ??= []).push({ key: 'F5', why: `after the stretch: no lawful place within ${C.hideBeyond} m beyond its trigger's edge for the hide carried from (${e.pos.x.toFixed(1)}, ${e.pos.z.toFixed(1)})` });
      unsplit(stretch, ours[0].groupId);
      return;
    }
    to.push({ x: best.x, z: best.z, yaw: yawOf({ x: at.x - best.x, y: 0, z: at.z - best.z }) });
  }
  const from = carried.map((e) => ({ x: e.pos.x, z: e.pos.z }));
  carried.forEach((e, i) => {
    const o = from[i];
    const n = to[i];
    const member = sq.members.find((m) => same(m.pos, o));
    for (const p of [e.pos, ...(member ? [member.pos] : [])]) Object.assign(p, feet(th, n.x, n.z));
    e.yaw = n.yaw;
    if (member) member.yaw = n.yaw;
    (stretch.replaced ??= []).push({ kind: 'enemy', id: e.id, by: BY });
    // its grove: the 5 × 5 m thicket centred on it and the eight canes round it
    for (const zn of level.zones)
      if (zn.tag === 'assassin-thicket' && Math.abs((zn.box.min.x + zn.box.max.x) / 2 - o.x) < 1e-6 && Math.abs((zn.box.min.z + zn.box.max.z) / 2 - o.z) < 1e-6) {
        let lo = Infinity;
        let hi = -Infinity;
        for (let x = n.x - 2.5; x <= n.x + 2.5 + 1e-9; x += 0.5) for (let z = n.z - 2.5; z <= n.z + 2.5 + 1e-9; z += 0.5) { const h = th(x, z); lo = Math.min(lo, h); hi = Math.max(hi, h); }
        zn.box = box3(n.x - 2.5, lo - 0.05, n.z - 2.5, n.x + 2.5, hi + 3, n.z + 2.5);
        (stretch.replaced ??= []).push({ kind: 'zone', id: zn.id, by: BY });
      }
    for (const [dx, dz] of GROVE_CANES)
      for (const d of level.decor)
        // (a cane's position is rounded to the millimetre where it is made: matched within 2 mm, rounded the same way)
        if (d.kind === 'bamboo' && d.tag === 'cane forest' && Math.abs(d.pos.x - (o.x + dx)) < 2e-3 && Math.abs(d.pos.z - (o.z + dz)) < 2e-3)
          Object.assign(d.pos, { x: mm(n.x + dx), y: mm(th(n.x + dx, n.z + dz)), z: mm(n.z + dz) }), (stretch.replaced ??= []).push({ kind: 'decor', id: d.id, by: BY });
  });
  home.checks.f5Stretched = { from, to };
  // (whole again: its hides beside its trigger — the stretch's guard no longer names it)
  unsplit(stretch, ours[0].groupId);
};

/** the stretch's guard: a group this phase made whole again comes off its list */
const mm = (v: number) => Math.round(v * 1000) / 1000;
/** (the stretch's record of what this phase re-placed: `stretch.test` compares everything else with the unstretched build) */
const BY = 'F5 (forest loop)';

function unsplit(stretch: StretchRecord, group: number): void {
  stretch.split = stretch.split.filter((q) => !(q.kind === 'group' && q.id === group));
}

/** THE VILLAGE WATCHTOWER's ARCHER (group 263): its second watch point marks the climb and moves with it, a block further
 *  north than its post. Its watch points are routes it scans while unaware, a player seen within `watchRadius` of one and
 *  `watchRange` of the archer: a point farther than `watchRange + watchRadius` from the post, before the stretch and after
 *  it, is one the archer could never see a player at — so the stretch changes nothing of the archer, and the guard comes off
 *  it. A point that was within reach before, or is after, keeps the guard on (a re-aim is then the lead's to rule). */
function towerWatchAfterStretch(level: Level, stretch: StretchRecord): void {
  const reach = ARCHER.watchRange + ARCHER.watchRadius;
  for (const q of stretch.split) {
    if (q.kind !== 'group') continue;
    const members = level.spawns.enemies.filter((e) => e.groupId === q.id);
    if (!members.length || members.some((e) => e.ambush || e.patrol?.length || e.class !== 'archer')) continue;
    // (new z → the old z it was carried from: by the cuts the stretched level's z lies past)
    const back = (z: number) => {
      let shift = 0;
      for (const c of stretch.cuts) if (z - shift > c.z + c.dz + 1e-9) shift += c.dz;
      return z - shift;
    };
    const harmless = members.every((e) => {
      const b0 = back(e.pos.z);
      return (e.watch ?? []).every((w) => {
        const moved = back(w.z) - b0 !== w.z - e.pos.z; // (a point carried by a cut its post was not)
        if (!moved) return true;
        const before = Math.hypot(w.x - e.pos.x, back(w.z) - b0);
        const after = Math.hypot(w.x - e.pos.x, w.z - e.pos.z);
        return before > reach && after > reach;
      });
    });
    if (harmless) unsplit(stretch, q.id);
  }
}
