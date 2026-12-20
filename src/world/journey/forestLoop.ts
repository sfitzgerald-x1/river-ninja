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
import type { Level } from '../../core/contract';
import { chainArc, chainAt, chainOf } from '../shrines';
import { LEG4_ROAD_LOOP } from '../relief.draft';
import { Parts } from './kit';
import { feet, fightGround } from './leg2';
import type { JourneyCtx, LegStructures, SquadSpec } from './types';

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
const lat = (yaw: number) => ({ x: Math.cos(yaw), z: -Math.sin(yaw) });

/**
 * F3's hides re-placed on the loop (a NAMED move, ids kept: the squad's members keep their order). Its trigger stays (on the
 * loop). Each hide: `along` m past the trigger on the loop, on the side away from the loop's other legs, the first lateral
 * offset that is walkable, dry, ≥ `hideRoad` from every part of the loop's road, ≥ 6.2 m beyond the trigger's edge, ahead of
 * it, ≥ 2.5 m from the others. Returns the old and new posts (for the statement).
 */
export function relocateF3(ctx: JourneyCtx, sq: SquadSpec, loopRoad: Vec3[], F: { along: readonly number[]; lateral: readonly number[] }): { from: { x: number; z: number }[]; to: Hide[] } {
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
        got = { x, z, yaw: yawOf({ x: at.x - x, y: 0, z: at.z - z }) };
      }
    }
    if (!got) throw new Error(`forest loop: F3's hide ${m} has no place on the loop`);
    to.push(got);
  }
  sq.members.forEach((mb, i) => {
    mb.pos = feet(th, to[i].x, to[i].z);
    mb.yaw = to[i].yaw;
  });
  return { from, to };
}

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
  const P = new Parts(ctx.terrain, 4, C.group);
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
  for (const [k, size] of C.sizes.entries()) {
    let placed: { at: Vec3; hides: Hide[]; fight: { x: number; z: number } } | null = null;
    const why: string[] = [];
    for (let t = s + 0.5; t <= end - 2 && !placed; t += 0.5) {
      const a = chainAt(ch, t);
      if (Math.hypot(a.x - S.shrine.x, a.z - S.shrine.z) < C.shrineClear || !dry(a.x, a.z)) { why.push(`${t} shrine/wet`); continue; }
      // the trigger: ≥ 15 m from every other group's post (and the ones placed here)
      const posts = [...otherPosts, ...placedAll.flatMap((p) => p.hides)];
      if (posts.some((p) => Math.hypot(p.x - a.x, p.z - a.z) < C.triggerPosts)) { why.push(`${t} post<24`); continue; }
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
          for (const off of S.lateral) {
            if (got) break;
            const x = q.x + L.x * side * off;
            const z = q.z + L.z * side * off;
            const d = Math.hypot(x - a.x, z - a.z) - C.radius;
            const ahead = chainArc(ch, x, z).s > t + 0.5;
            // (a hide ≥ 15 m from every OTHER group's trigger, too: no two groups' fights can merge)
            const nearTrigger = [...leg4.squads.map((sq) => sq.members[0].ambush?.at).filter((v): v is Vec3 => !!v), ...placedAll.map((p) => p.at)].some((v) => Math.hypot(v.x - x, v.z - z) < C.otherPosts);
            const nearFight = fights.some((f) => Math.hypot(f.x - x, f.z - z) < S.spacing);
            if (d >= 6.2 && ahead && !nearTrigger && !nearFight && !insideLoop(x, z) && chainArc(ch, x, z).d >= C.hideOther && flat(x, z, 0.35) && dry(x, z) && Math.hypot(x - S.shrine.x, z - S.shrine.z) >= C.shrineClear && hides.every((h) => Math.hypot(h.x - x, h.z - z) >= 2.5))
              got = { x, z, yaw: yawOf({ x: a.x - x, y: 0, z: a.z - z }) };
          }
        }
        if (!got) break;
        hides.push(got);
      }
      if (hides.length !== size) { why.push(`${t} hide${hides.length}`); continue; }
      // the fight: the levellest 12 × 12 m square on the road between the trigger and the hides, ≤ the grade, holding no
      // solid, ≥ 25.5 m from every other fight ground
      let fight: { x: number; z: number; grade: number } | null = null;
      for (let u = -2; u <= 8; u += 1) {
        const c = chainAt(ch, t + u);
        // (the lead's rule: the fight ground ≥ `spacing` from every OTHER group's posts; and it holds no ground solid)
        if (solidIn(c.x, c.z, 6.5) || [...otherPosts, ...placedAll.flatMap((p) => p.hides)].some((p) => Math.hypot(p.x - c.x, p.z - c.z) < S.spacing)) continue;
        let g = 0;
        for (let x = c.x - 5; x <= c.x + 5 && g <= S.fightGrade; x += 0.5) for (let z = c.z - 5; z <= c.z + 5; z += 0.5) g = Math.max(g, Math.hypot(th(x + 0.5, z) - th(x, z), th(x, z + 0.5) - th(x, z)) / 0.5);
        if (g <= S.fightGrade && (!fight || g < fight.grade)) fight = { x: c.x, z: c.z, grade: g };
      }
      if (!fight) { why.push(`${t} fight`); continue; }
      placed = { at: { x: a.x, y: th(a.x, a.z), z: a.z }, hides, fight };
      s = t;
    }
    if (!placed) {
      const first = s + 0.5;
      const bins = new Map<string, Map<string, number>>();
      for (const w of why) { const [t, r] = [Number(w.split(' ')[0]), w.split(' ').slice(1).join(' ')]; const q = chainAt(ch, t); const key = `${Math.floor(t / 5) * 5} (${q.x.toFixed(0)},${q.z.toFixed(0)})`; const m = bins.get(key) ?? new Map(); m.set(r, (m.get(r) ?? 0) + 1); bins.set(key, m); }
      throw new Error(`forest loop: ambush F${4 + k} has no place on the loop; search ${first.toFixed(1)}…${(end - 2).toFixed(1)}; placed ${JSON.stringify(placedAll.map((p) => ({ k: p.key, at: [+p.at.x.toFixed(1), +p.at.z.toFixed(1)], h: p.hides.map((h) => [+h.x.toFixed(1), +h.z.toFixed(1)]) })))}; fights ${JSON.stringify(fights.map((f) => [+f.x.toFixed(1), +f.z.toFixed(1)]))}; other fights ${JSON.stringify(otherFights.map((f) => [+f.x.toFixed(1), +f.z.toFixed(1)]))}\n${[...bins].map(([b, m]) => `${b}: ${[...m].map(([r, n]) => `${r}×${n}`).join(' ')}`).join('\n')}`);
    }
    const key = `F${4 + k}`;
    fightGround(P, key, [placed.fight.x, placed.fight.z], true);
    fights.push(placed.fight);
    placedAll.push({ key, at: placed.at, hides: placed.hides });
    P.out.squads.push({ key, members: placed.hides.map((h) => ({ kind: 'ninja' as const, class: 'phantom' as const, pos: feet(th, h.x, h.z), yaw: h.yaw, ambush: { at: placed!.at, radius: C.radius } })) });
  }
  // every hide's own grove (F3's new hides, F4's, F5's): a 5 × 5 m thicket and canes round it
  const groves = [...(f3?.members.map((m) => ({ x: m.pos.x, z: m.pos.z })) ?? []), ...placedAll.flatMap((p) => p.hides)];
  for (const h of groves) {
    const g = P.range(h.x - 2.5, h.z - 2.5, h.x + 2.5, h.z + 2.5);
    P.out.zones.push({ kind: 'thicket', box: box3(h.x - 2.5, g.min - 0.05, h.z - 2.5, h.x + 2.5, g.max + 3, h.z + 2.5), tag: 'assassin-thicket' });
    for (const [dx, dz] of [[-1.6, -1.2], [1.5, -1.5], [-1.3, 1.6], [1.4, 1.2], [0, -2.1], [-2.1, 0.2], [2.1, -0.1], [0.2, 2.1]]) P.decor('bamboo', h.x + dx, h.z + dz, { tag: 'cane forest' });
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
  return P.out;
}
