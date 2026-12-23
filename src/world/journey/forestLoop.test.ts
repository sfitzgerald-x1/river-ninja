// THE FOREST LOOP (the user: the snow road through the new loop, the old shortcut closed by bamboo; the lead's ruling (A)):
// on the finished level (`buildJourney`), seed 1 by default, seeds 1–3 in the long form. The two new ambushes F4 / F5 (ids
// 2310–2315, groups 301 / 302, applied late: nothing on main renumbers), F3's named moves (its hides and its fight square),
// the lead's spacing rules, the palisade (its top out of reach, ≥ 1.5 m off the loop road, no wedge gap), and a real body
// never stuck round the palisade and the bench's shelf (the whole loop's length in the long form). The walks that spring
// each group are forestLoopWalk.test.ts.
import { describe, expect, it } from 'vitest';
import { MAX_WALK_SLOPE_DEG, type Level, type Solid } from '../../core/contract';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../ascent/journey';
import { loopParts } from './forestLoop.testkit';
import { bodySurvey } from '../bodySurvey';
import { chainArc, chainOf } from '../shrines';
import { dropWithin, FOREST_LOOP, LOOP_LINE } from './forestLoop';
import { LEG4_LOOP_SHELF, LEG4_ROAD } from '../relief.draft';
import { FOREST_LOOP_ON } from '../relief';
import { FOREST_PURSUIT_PATH, LEG4 } from './leg4';
import { longForm } from './mode';
import { FOREST_HUNT_ON } from './forestHunt';
import { FOREST_BROOK_OF } from '../forestBrook';
import { FOREST_GROUND_ON } from '../forestGround';
import { STRETCH_OF } from '../stretch';
import { YARD_GROVE_BY } from './yardGrove';
// (the old forest loop's own checks: run with the hunters' forest OFF — the loop as built, before the forest replaces it —
// and with the terrain coder's forest ground OFF too: that ground is the forest's, never the loop's (its west foot rises over
// the loop's shelf groves; with the forest on, the forest retires them))
FOREST_HUNT_ON.on = false;
FOREST_GROUND_ON.on = false;

const SEEDS = longForm() ? [1, 2, 3] : [1];
/** the level as the player gets it, the hunters' forest and its ground on (this file's other checks have them off) */
function finishedLevel(seed: number): Level {
  FOREST_HUNT_ON.on = FOREST_GROUND_ON.on = true;
  try {
    return buildJourney(seed);
  } finally {
    FOREST_HUNT_ON.on = FOREST_GROUND_ON.on = false;
  }
}
/** THE NO-DROP RULE's NAMED EXCEPTIONS, by group. Each pins its ONE approved trigger (position, radius, and per seed its worst
 *  drop within 10 m and within 5 m) and each approved hide BY SPAWN ID (its position and per-seed drops) — Sol's round 2 on
 *  #416: a waiver keyed by group with limits by array position let a new spawn or a second trigger slip through. A waived
 *  group's member that is not an approved id, stands off its approved spot, or carries another trigger is a problem. Drops
 *  are measured exactly (`dropWithin`, 0.1 m). Every other ambush, present and future, passes the rule.
 *  - F1 / F2 (groups 260 / 261, main's own forest ambushes): EXEMPT — the lead's ruling (banks, not pits; the boss coder's
 *    fighter rows on d3794e06: leashed 0.00 / 0.40 pips, pursuing 0.75 / 0.70, 0 deaths).
 *  - group 15 (leg 1, ids 101 / 102, the world coder's builder): EXEMPT — the lead's ruling: 4 cm over the line at 10 m and
 *    1.83 m within 5 m, a bank; on main since launch with clean walker rows.
 *  - group 232 (leg 3, ids 2105 / 2106, the slot gorge's entry-deck pair, its trigger 3.60 m over the gorge within 5 m):
 *    EXEMPT — the lead's ruling, the lip is not a hazard: the enemies coder's fighter at its trigger (main 6cee3de4, seeds
 *    1–3, 6 pips, 40 fights): 0 fighters off the deck's edge (the blades jump down to the terrace and fight there); the two
 *    blades alone a median 0 pips, worst 2. (That fight's deaths are archer 2104's on the upper deck: a separate finding.)
 *  - group 300 (leg 1, ids 2300 / 2301, the two blades before the Bandit King, #398): EXEMPT — the lead's ruling: its trigger
 *    by the stream (the ford waiver's) 4.29 m over the stream's bank within 10 m, 4.03 m within 5 m; the water is wadeable
 *    and the ford is the way back; the enemies coder's fighter there, 20 runs at the 4-pip start: 0 deaths, a median 1 pip
 *    lost (worst 2), cleared in 5 s. */
type Pins = Record<number, [number, number]>;
const EXEMPT: Record<number, { key: string; trigger: { at: [number, number]; y: number; radius: number; pins: Pins }; hides: Record<number, { pos: [number, number]; ys: Record<number, number>; pins: Pins }> }> = {
  // (F1 and F2 are not in the finished game, the hunters' forest took their place: only the tests of borrowed waivers below, on the
  // old level, use these two)
  260: { key: 'F1', trigger: { at: [-10.917, 573.042], y: 67.742, radius: 4, pins: { 1: [3.13, 2.64], 2: [3.42, 2.71], 3: [3.81, 2.68] } }, hides: {
    2200: { pos: [-5.879, 582.332], ys: { 1: 67.074, 2: 66.401, 3: 66.203 }, pins: { 1: [0.26, 0.26], 2: [0.29, 0.29], 3: [0.41, 0.41] } },
    2201: { pos: [-18.413, 565.472], ys: { 1: 65.962, 2: 65.96, 3: 66.073 }, pins: { 1: [1.48, 0.87], 2: [1.61, 0.91], 3: [2.11, 1.05] } },
    2202: { pos: [-5.142, 585.478], ys: { 1: 67.116, 2: 66.988, 3: 66.975 }, pins: { 1: [0.3, 0.12], 2: [0.87, 0.84], 3: [1.18, 1.14] } },
  } },
  261: { key: 'F2', trigger: { at: [11.585, 605.689], y: 66.922, radius: 4, pins: { 1: [0.95, 0.28], 2: [1.13, 0.41], 3: [1.03, 0.36] } }, hides: {
    2203: { pos: [16.987, 615.265], ys: { 1: 66.399, 2: 66.331, 3: 66.308 }, pins: { 1: [2.03, 1.09], 2: [1.97, 1.02], 3: [1.94, 1.0] } },
    2204: { pos: [18.069, 618.127], ys: { 1: 65.979, 2: 65.783, 3: 65.911 }, pins: { 1: [1.72, 1.52], 2: [1.54, 1.33], 3: [1.63, 1.45] } },
    2205: { pos: [19.15, 620.989], ys: { 1: 64.923, 2: 64.918, 3: 64.923 }, pins: { 1: [1.44, 0.55], 2: [1.32, 0.54], 3: [1.25, 0.55] } },
  } },
  15: { key: 'leg 1 group 15', trigger: { at: [60.836, -345.867], y: 3.092, radius: 9, pins: { 1: [2.04, 1.83], 2: [2.04, 1.83], 3: [2.04, 1.83] } }, hides: {
    101: { pos: [65.97, -349.351], ys: { 1: 3.197, 2: 3.177, 3: 3.187 }, pins: { 1: [0.37, 0.11], 2: [0.35, 0.09], 3: [0.36, 0.1] } },
    102: { pos: [67.012, -346.545], ys: { 1: 3.19, 2: 3.17, 3: 3.18 }, pins: { 1: [0.12, 0.08], 2: [0.1, 0.06], 3: [0.11, 0.07] } },
  } },
  232: { key: 'leg 3 group 232', trigger: { at: [36.0, 414.0], y: 47.8, radius: 3, pins: { 1: [3.69, 3.6], 2: [3.69, 3.6], 3: [3.69, 3.6] } }, hides: {
    2105: { pos: [40.0, 430.5], ys: { 1: 50.99, 2: 50.992, 3: 50.993 }, pins: { 1: [1.9, 0.03], 2: [1.9, 0.02], 3: [1.9, 0.02] } },
    2106: { pos: [48.0, 430.5], ys: { 1: 50.987, 2: 50.993, 3: 50.991 }, pins: { 1: [2.32, 0.05], 2: [2.32, 0.02], 3: [2.32, 0.03] } },
  } },
  300: { key: 'leg 1 group 300', trigger: { at: [59.5, -385.8], y: 4.918, radius: 3, pins: { 1: [4.3, 4.03], 2: [4.3, 4.03], 3: [4.3, 4.03] } }, hides: {
    2300: { pos: [52.0, -378.0], ys: { 1: 3.982, 2: 3.963, 3: 3.976 }, pins: { 1: [1.18, 0.63], 2: [1.16, 0.61], 3: [1.17, 0.62] } },
    2301: { pos: [54.0, -376.0], ys: { 1: 3.657, 2: 3.657, 3: 3.657 }, pins: { 1: [1.71, 0.57], 2: [1.71, 0.57], 3: [1.71, 0.57] } },
  } },
};
/** The palace's court groups (`ambush.leash`), by id: not road ambushes, so outside the no-drop rule. */
const COURT: readonly number[] = [502, 507, 514, 517, 521, 522]; // (521, 522: the two waiting heavies)

/** THE NO-DROP RULE over every ambush on a level (by its marker, grouped by group): the problems, and a log line per group.
 *  THE RULE MEANS GROUND (the lead's ruling (b)): standable ground lower than the fight ground that a body reaches by a walk, a
 *  knock or a fall, with no climb. A wall top someone climbed onto is not a drop (so the measure reads the heightfield).
 *  An ordinary group: EVERY distinct trigger its members carry and every hide ≤ the rule's depth, by `dropWithin` AND by an
 *  independent sweep (its own 0.1 m grid half a cell off dropWithin's, the heightfield's slopeDeg vs the walk limit). A waived
 *  group (EXEMPT): every member an approved spawn id, on its approved spot (≤ 0.05 m), carrying the ONE approved trigger
 *  (≤ 0.05 m, same radius), each within its own pinned drops. */
function noDropProblems(L: Level, seed: number): { problems: string[]; lines: string[]; checked: number[] } {
  const hf = new Heightfield(L.terrain);
  const h = (x: number, z: number) => hf.height(x, z);
  const { depth, reach } = FOREST_LOOP.drop;
  const sweep = (x: number, z: number, r: number): number => {
    const R = r + reach;
    const ref = h(x, z);
    let worst = 0;
    for (let px = Math.floor((x - R) * 10) / 10 + 0.05; px <= x + R; px += 0.1)
      for (let pz = Math.floor((z - R) * 10) / 10 + 0.05; pz <= z + R; pz += 0.1) {
        if ((px - x) ** 2 + (pz - z) ** 2 > R * R) continue;
        const d = ref - h(px, pz);
        if (d > worst && hf.slopeDeg(px, pz) <= MAX_WALK_SLOPE_DEG) worst = d;
      }
    return worst;
  };
  const drop = (x: number, z: number, r: number, R: number) => dropWithin(hf, x, z, r, R, h(x, z)).drop;
  const groups = new Map<number, typeof L.spawns.enemies>();
  // (a COURT's group, `ambush.leash`, is no road ambush: its circle covers a walled court, it springs only for a player inside its
  // box and arrives only inside it — the palace's four)
  for (const e of L.spawns.enemies) if (e.ambush && !e.ambush.leash) groups.set(e.groupId, [...(groups.get(e.groupId) ?? []), e]);
  const problems: string[] = [];
  const lines: string[] = [];
  // (the skipped ones are named: a future road ambush that sets `leash` may not leave the rule silently)
  const strangers = [...new Set(L.spawns.enemies.filter((e) => e.ambush?.leash).map((e) => e.groupId))].filter((g) => !COURT.includes(g));
  if (strangers.length) problems.push(`groups ${strangers}: a leash, but not a named court group`);
  for (const [g, all] of [...groups].sort((p, q) => p[0] - q[0])) {
    // (Sol's round 4: a NaN passes every `>` comparison — a coordinate that is not finite is a problem, never sampled; and
    // every pin below FAILS unless its distance is ≤ the tolerance)
    const finite = (m: (typeof all)[number]) => [m.pos.x, m.pos.y, m.pos.z, m.ambush!.at.x, m.ambush!.at.y, m.ambush!.at.z, m.ambush!.radius].every(Number.isFinite);
    for (const m of all) if (!finite(m)) problems.push(`group ${g}: member ${m.id} has a coordinate that is not finite (hide (${m.pos.x}, ${m.pos.y}, ${m.pos.z}), trigger (${m.ambush!.at.x}, ${m.ambush!.at.y}, ${m.ambush!.at.z}) r ${m.ambush!.radius})`);
    const members = all.filter(finite);
    if (!members.length) continue;
    const ex = EXEMPT[g];
    const triggers = [...new Map(members.map((m) => [`${m.ambush!.at.x.toFixed(3)},${m.ambush!.at.z.toFixed(3)},${m.ambush!.radius}`, m.ambush!])).values()];
    if (ex) {
      const T = ex.trigger;
      const tp = T.pins[seed];
      if (!tp) problems.push(`group ${g} (${ex.key}): no pins for seed ${seed}`);
      const seen = new Map<number, number>();
      for (const m of members) {
        const a = m.ambush!;
        seen.set(m.id, (seen.get(m.id) ?? 0) + 1);
        // the trigger it CARRIES: the approved spot, height and radius (≤ 0.05 m), AND measured where it actually is (Sol's
        // round 3: a trigger moved within the tolerance is still measured at its own coordinates, against the pinned caps)
        if (!(Math.hypot(a.at.x - T.at[0], a.at.z - T.at[1]) <= 0.05) || !(Math.abs(a.at.y - T.y) <= 0.05) || a.radius !== T.radius)
          problems.push(`group ${g} (${ex.key}): member ${m.id} carries trigger (${a.at.x.toFixed(3)}, ${a.at.y.toFixed(3)}, ${a.at.z.toFixed(3)}) r ${a.radius}, not the approved (${T.at[0]}, ${T.y}, ${T.at[1]}) r ${T.radius}`);
        if (tp) {
          const t10 = drop(a.at.x, a.at.z, a.radius, reach), t5 = drop(a.at.x, a.at.z, a.radius, 5);
          if (t10 > tp[0] + 0.01 || t5 > tp[1] + 0.01) problems.push(`group ${g} (${ex.key}): member ${m.id}'s trigger drops ${t10.toFixed(3)} / ${t5.toFixed(3)} m where it is, over the pins ${tp[0]} / ${tp[1]}`);
        }
        const H = ex.hides[m.id];
        if (!H) { problems.push(`group ${g} (${ex.key}): member ${m.id} is not an approved hide (approved: ${Object.keys(ex.hides).join(', ')})`); continue; }
        const hy = H.ys[seed];
        if (hy === undefined || !(Math.hypot(m.pos.x - H.pos[0], m.pos.z - H.pos[1]) <= 0.05) || !(Math.abs(m.pos.y - hy) <= 0.05))
          problems.push(`group ${g} (${ex.key}): hide ${m.id} at (${m.pos.x.toFixed(3)}, ${m.pos.y.toFixed(3)}, ${m.pos.z.toFixed(3)}), off its approved (${H.pos[0]}, ${hy}, ${H.pos[1]})`);
        const hp = H.pins[seed];
        const d10 = drop(m.pos.x, m.pos.z, 0, reach), d5 = drop(m.pos.x, m.pos.z, 0, 5);
        if (!hp) problems.push(`group ${g} (${ex.key}): hide ${m.id} has no pins for seed ${seed}`);
        else if (d10 > Math.max(depth, hp[0]) + 0.01 || d5 > Math.max(depth, hp[1]) + 0.01) problems.push(`group ${g} (${ex.key}): hide ${m.id} drops ${d10.toFixed(3)} / ${d5.toFixed(3)} m, over its pins ${hp[0]} / ${hp[1]}`);
      }
      for (const [id, n] of seen) if (n > 1) problems.push(`group ${g} (${ex.key}): hide ${id} appears ${n} times`);
      lines.push(`group ${g} (${ex.key}, exempt) [${members.map((m) => m.id).join(', ')}]: ${triggers.length} trigger(s)`);
      continue;
    }
    const tr = triggers.map((a) => ({ a, d: drop(a.at.x, a.at.z, a.radius, reach), i: sweep(a.at.x, a.at.z, a.radius) }));
    const hs = members.map((m) => ({ m, d: drop(m.pos.x, m.pos.z, 0, reach), i: sweep(m.pos.x, m.pos.z, 0) }));
    for (const t of tr) if (t.d > depth || t.i > depth) problems.push(`group ${g}: trigger (${t.a.at.x.toFixed(2)}, ${t.a.at.z.toFixed(2)}) r ${t.a.radius} drops ${t.d.toFixed(3)} m (independent ${t.i.toFixed(3)}) > ${depth}`);
    for (const x of hs) if (x.d > depth || x.i > depth) problems.push(`group ${g}: hide ${x.m.id} drops ${x.d.toFixed(3)} m (independent ${x.i.toFixed(3)}) > ${depth}`);
    lines.push(`group ${g} [${members.map((m) => m.id).join(', ')}]: trigger(s) ${tr.map((t) => `${t.d.toFixed(3)} (${t.i.toFixed(3)})`).join(', ')} m, hides ${hs.map((x) => `${x.d.toFixed(3)} (${x.i.toFixed(3)})`).join(' / ')} m`);
  }
  return { problems, lines, checked: [...groups.keys()] };
}

const KIT_LIP = 6.7; // Phase's lip reach (the lead's lip rule)


describe('the forest loop: F4 / F5, F3 moved, the palisade, nobody stuck', () => {
  for (const seed of SEEDS) {
    const L = buildJourney(seed);
    const { leg4, loop } = loopParts(L);
    const ch = chainOf(LOOP_LINE.map(([x, y, z]) => ({ x, y, z })));
    const shrine = LEG4.shrines.village;
    const groupOf = (id: number) => L.spawns.enemies.find((e) => e.id === id)!.groupId;
    const f3 = leg4.squads.find((s) => s.key === 'F3')!;
    const f3Group = L.spawns.enemies.find((e) => Math.hypot(e.pos.x - f3.members[0].pos.x, e.pos.z - f3.members[0].pos.z) < 0.01)!.groupId;
    const groups = [
      { key: 'F3', group: f3Group, sq: f3, fight: leg4.checks.fights.find((f) => f.key === 'F3')! },
      ...loop.squads.map((sq) => ({ key: sq.key, group: 0, sq, fight: loop.checks.fights.find((f) => f.key === sq.key)! })),
    ];

    it(`seed ${seed}: F4 and F5 spawn as ninjas 2310–2315 in groups 301 / 302, phantoms, each an ambush of radius ${FOREST_LOOP.radius}; F3 keeps its ids and group`, () => {
      const ids = L.spawns.enemies.filter((e) => e.id >= FOREST_LOOP.ninja && e.id < FOREST_LOOP.ninja + 6);
      expect(ids.map((e) => e.id).sort((a, b) => a - b)).toEqual([2310, 2311, 2312, 2313, 2314, 2315]);
      for (const e of ids) {
        expect(e.class).toBe('phantom');
        expect(e.ambush!.radius).toBe(FOREST_LOOP.radius);
      }
      expect(new Set(ids.slice(0, 3).map((e) => groupOf(e.id)))).toEqual(new Set([FOREST_LOOP.group]));
      expect(new Set(ids.slice(3).map((e) => groupOf(e.id)))).toEqual(new Set([FOREST_LOOP.group + 1]));
      // F3: three phantoms, one group, its hides at the named move's new posts
      const moved = leg4.checks.f3Moved!;
      const f3e = L.spawns.enemies.filter((e) => e.groupId === f3Group);
      expect(f3e).toHaveLength(3);
      for (const [i, h] of moved.to.entries()) expect(Math.hypot(f3e[i].pos.x - h.x, f3e[i].pos.z - h.z)).toBeLessThan(0.01);
      // F3's fight square: moved south (a named move), 12 × 12 kept, its north edge clear of the palisade
      const fm = loop.checks.f3FightMoved!;
      expect(fm.to.z).toBeLessThan(fm.from.z);
      expect(fm.to.z + 6).toBeLessThanOrEqual(loop.checks.palisade!.box.min.z);
      console.log(`FOREST LOOP seed ${seed}: F3 group ${f3Group} ids ${f3e.map((e) => e.id).join(',')} hides ${moved.from.map((h) => `(${h.x.toFixed(1)}, ${h.z.toFixed(1)})`).join(' ')} → ${moved.to.map((h) => `(${h.x.toFixed(1)}, ${h.z.toFixed(1)})`).join(' ')}; fight square (${loop.checks.f3FightMoved?.from.x.toFixed(2)}, ${loop.checks.f3FightMoved?.from.z.toFixed(2)}) → (${loop.checks.f3FightMoved?.to.x.toFixed(2)}, ${loop.checks.f3FightMoved?.to.z.toFixed(2)}); F4 / F5 ${ids.map((e) => `${e.id} g${groupOf(e.id)} (${e.pos.x.toFixed(1)}, ${e.pos.z.toFixed(1)})`).join(', ')}`);
    });

    it(`seed ${seed}: the lead's rules — triggers on the road, F4 / F5's ≥ 24 m from every other group's post; each trigger's edge ≥ 6 m short of its hides; fight grounds ≥ 25.5 m from every other group's post; F4 / F5 ≥ 25 m from the Village shrine and outside the loop`, () => {
      const lines: string[] = [];
      for (const g of groups) {
        const at = g.sq.members[0].ambush!.at;
        const others = groups.filter((o) => o !== g).flatMap((o) => o.sq.members.map((m) => m.pos));
        const near = Math.min(...others.map((p) => Math.hypot(p.x - at.x, p.z - at.z)));
        const edge = Math.min(...g.sq.members.map((m) => Math.hypot(m.pos.x - at.x, m.pos.z - at.z))) - g.sq.members[0].ambush!.radius;
        const fightNear = Math.min(...others.map((p) => Math.hypot(p.x - g.fight.x, p.z - g.fight.z)));
        lines.push(`${g.key}: trigger (${at.x.toFixed(1)}, ${at.z.toFixed(1)}) on the road ${chainArc(ch, at.x, at.z).d.toFixed(2)} m; nearest other post ${near.toFixed(1)} m; hides ${edge.toFixed(1)} m beyond its edge; fight (${g.fight.x.toFixed(1)}, ${g.fight.z.toFixed(1)}) ${fightNear.toFixed(1)} m from the nearest other post`);
        expect(edge).toBeGreaterThanOrEqual(6);
        expect(fightNear).toBeGreaterThanOrEqual(25.5);
        if (g.key !== 'F3') {
          expect(chainArc(ch, at.x, at.z).d).toBeLessThan(0.1);
          expect(near).toBeGreaterThanOrEqual(FOREST_LOOP.triggerPosts);
          for (const p of [at, ...g.sq.members.map((m) => m.pos)]) expect(Math.hypot(p.x - shrine.x, p.z - shrine.z)).toBeGreaterThanOrEqual(FOREST_LOOP.shrineClear);
          // outside the loop (its line closed into a polygon)
          for (const m of g.sq.members) {
            let inside = false;
            for (let i = 0, j = LOOP_LINE.length - 1; i < LOOP_LINE.length; j = i++) {
              const [ax, , az] = LOOP_LINE[i];
              const [bx, , bz] = LOOP_LINE[j];
              if (az > m.pos.z !== bz > m.pos.z && m.pos.x < ((bx - ax) * (m.pos.z - az)) / (bz - az) + ax) inside = !inside;
            }
            expect(inside).toBe(false);
          }
        }
      }
      console.log(`FOREST LOOP seed ${seed}:\n  ${lines.join('\n  ')}`);
    });

    it(`seed ${seed}: the white assassins' pursuit (contract #406) — all 15 forest phantoms (F1–F5) pursue along the forest road's drawn pieces in walking order (${FOREST_PURSUIT_PATH.join(', ')}), each naming exactly one of the level's paths with ≥ 2 points; joined end to end they run the whole forest road, every trigger and hide within 25 m of the line`, () => {
      const forest = L.spawns.enemies.filter((e) => [2200, 2201, 2202, 2203, 2204, 2205, 2206, 2207, 2208, 2310, 2311, 2312, 2313, 2314, 2315].includes(e.id));
      expect(forest).toHaveLength(15);
      const amb = (e: (typeof forest)[number]) => e.ambush!;
      for (const e of forest) {
        expect(amb(e).pursue).toBe(true);
        expect(amb(e).pursuePath).toEqual(FOREST_PURSUIT_PATH);
      }
      const line: { x: number; y: number; z: number }[] = [];
      for (const id of FOREST_PURSUIT_PATH) {
        const ps = (L.paths ?? []).filter((p) => p.id === id);
        expect(ps, id).toHaveLength(1);
        expect(ps[0].points.length).toBeGreaterThanOrEqual(2);
        line.push(...ps[0].points);
      }
      const pc = chainOf(line);
      const far = Math.max(...forest.flatMap((e) => [chainArc(pc, amb(e).at.x, amb(e).at.z).d, chainArc(pc, e.pos.x, e.pos.z).d]));
      expect(far).toBeLessThan(25);
      console.log(`FOREST LOOP seed ${seed}: pursuit line ${FOREST_PURSUIT_PATH.length} pieces, ${line.length} points (${line[0].x}, ${line[0].z}) → (${line[line.length - 1].x}, ${line[line.length - 1].z}); farthest trigger or hide ${far.toFixed(1)} m from it; groups ${[...new Set(forest.map((e) => e.groupId))].join(', ')}`);
    });

    it(`seed ${seed}: THE NO-DROP RULE (the lead's) — no standable ground more than ${FOREST_LOOP.drop.depth} m lower within ${FOREST_LOOP.drop.reach} m of a road ambush's trigger disc or any of its hides: every ambush of the FINISHED level by its marker, present and future (groups 15, 300 and 232 exempt by name, pinned at their present drops); on the loop's own level F4 / F5's hides ${FOREST_LOOP.hideBeyond} m or less beyond the trigger's edge; F4's hides on the bench's shelf, ${FOREST_LOOP.cutClear} m off its cut faces`, () => {
      const { depth, reach } = FOREST_LOOP.drop;
      // EVERY road ambush on the finished level, by its marker — present and future; the named exceptions by spawn id
      const { problems, lines, checked } = noDropProblems(finishedLevel(seed), seed);
      expect(problems).toEqual([]);
      // (it says what it looked at: the three waived road groups are among them, and none of the old forest's F1–F5, which nobody meets)
      expect([15, 232, 300].filter((g) => !checked.includes(g))).toEqual([]);
      expect([260, 261, 262, 301, 302].filter((g) => checked.includes(g))).toEqual([]);
      for (const sq of loop.squads) {
        const at = sq.members[0].ambush!.at;
        for (const m of sq.members) expect(Math.hypot(m.pos.x - at.x, m.pos.z - at.z) - FOREST_LOOP.radius).toBeLessThanOrEqual(FOREST_LOOP.hideBeyond + 1e-6);
      }
      const sh = LEG4_LOOP_SHELF;
      for (const m of loop.squads.find((sq) => sq.key === 'F4')!.members) {
        expect(m.pos.x).toBeGreaterThanOrEqual(sh.x0 + FOREST_LOOP.cutClear - 1e-6);
        expect(m.pos.x).toBeLessThanOrEqual(sh.x1 + 1e-6);
        expect(m.pos.z).toBeGreaterThanOrEqual(sh.z0 + FOREST_LOOP.cutClear - 1e-6);
        expect(m.pos.z).toBeLessThanOrEqual(sh.z1 + 1e-6);
      }
      console.log(`FOREST LOOP seed ${seed} drops (≤ ${depth} m within ${reach} m; every ambush by its marker):\n  ${lines.join('\n  ')}`);
    });

    it(`seed ${seed}: the palisade — 3 solids across the old road's connector, its top out of reach (the highest ground within 10 m + ${KIT_LIP} + 1.5), ≥ 1.5 m off the loop road, no 0.5–1.4 m gap to another solid`, () => {
      const P = loop.checks.palisade!;
      const pal = L.solids.filter((s) => s.tag === 'forest-palisade');
      expect(pal).toHaveLength(3);
      for (const s of pal) expect(s.box.max.y).toBeCloseTo(P.top, 6);
      // the highest ground within 10 m, sampled on the level itself
      const hf = new Heightfield(L.terrain);
      let gMax = -Infinity;
      for (let x = P.box.min.x - 10; x <= P.box.max.x + 10; x += 0.5)
        for (let z = P.box.min.z - 10; z <= P.box.max.z + 10; z += 0.5) {
          const dx = Math.max(P.box.min.x - x, 0, x - P.box.max.x);
          const dz = Math.max(P.box.min.z - z, 0, z - P.box.max.z);
          if (Math.hypot(dx, dz) <= 10) gMax = Math.max(gMax, hf.height(x, z));
        }
      expect(P.top).toBeGreaterThanOrEqual(gMax + KIT_LIP + 1.5 - 0.01);
      for (const s of pal)
        for (let x = s.box.min.x; x <= s.box.max.x + 1e-9; x += 0.25)
          for (const z of [s.box.min.z, s.box.max.z]) expect(chainArc(ch, x, z).d - FOREST_LOOP.half).toBeGreaterThanOrEqual(1.5 - 1e-6);
      const near = L.solids.filter((s) => !pal.includes(s) && s.box.max.y - s.box.min.y > 1.2 && gap(s, P.box) < 1.4);
      for (const s of near) expect(gap(s, P.box) < 0.5).toBe(true);
      console.log(`FOREST LOOP seed ${seed}: palisade x ${P.box.min.x}…${P.box.max.x} z ${P.box.min.z.toFixed(2)}…${P.box.max.z.toFixed(2)} top ${P.top} (ground within 10 m ≤ ${gMax.toFixed(2)}: slack ${(P.top - gMax - KIT_LIP).toFixed(2)} m); ids ${pal.map((s) => s.id).join(',')}; solids within 1.4 m: ${near.map((s) => `${s.id} ${s.tag}`).join(', ') || 'none'}`);
    });

    it(`seed ${seed}: a real body is never stuck round the palisade and on the bench's shelf${longForm() ? ', and along the whole loop' : ''}`, { timeout: 600000 }, () => {
      const P = loop.checks.palisade!.box;
      const areas = [
        { x0: P.min.x - 3, z0: P.min.z - 3, x1: P.max.x + 3, z1: P.max.z + 3 },
        { x0: -64, z0: 592, x1: -46, z1: 616 },
      ];
      if (longForm())
        for (let i = 1; i < LOOP_LINE.length; i++) {
          const [ax, , az] = LOOP_LINE[i - 1];
          const [bx, , bz] = LOOP_LINE[i];
          areas.push({ x0: Math.min(ax, bx) - 4, z0: Math.min(az, bz) - 4, x1: Math.max(ax, bx) + 4, z1: Math.max(az, bz) + 4 });
        }
      let drops = 0;
      const stuck: string[] = [];
      for (const a of areas) {
        const r = bodySurvey(L, a, 0.5);
        drops += r.drops;
        stuck.push(...r.stuck);
      }
      console.log(`FOREST LOOP seed ${seed}: body survey ${areas.length} areas, ${drops} drops, ${stuck.length} stuck${stuck.length ? `: ${stuck.slice(0, 5).join('; ')}` : ''}`);
      expect(stuck).toEqual([]);
    });
  }
});

function gap(s: Solid, b: { min: { x: number; z: number }; max: { x: number; z: number } }): number {
  const dx = Math.max(b.min.x - s.box.max.x, 0, s.box.min.x - b.max.x);
  const dz = Math.max(b.min.z - s.box.max.z, 0, s.box.min.z - b.max.z);
  return Math.hypot(dx, dz);
}

describe('the forest loop is ONE feature: with FOREST_LOOP_ON off, the road is main\'s', () => {
  it('seed 1: FOREST_LOOP_ON off — `snow-road-3` keeps LEG4_ROAD\'s points (Sol\'s review of #416), no palisade, no F4 / F5', () => {
    FOREST_LOOP_ON.on = false;
    try {
      const L = buildJourney(1);
      const road = L.paths!.find((p) => p.id === 'snow-road-3' && p.leg === 4 && p.surface === 'earth')!;
      const main = LEG4_ROAD.find((p) => p.id === 'snow-road-3')!;
      expect(road.points.map((q) => [q.x, q.z])).toEqual(main.points.map(([x, , z]) => [x, z]));
      expect(L.solids.some((q) => q.tag === 'forest-palisade')).toBe(false);
      expect(L.spawns.enemies.some((e) => e.groupId === 301 || e.groupId === 302)).toBe(false);
      console.log(`FOREST LOOP off: snow-road-3 ${road.points.length} points (main's ${main.points.length}); palisade solids 0; groups 301 / 302 absent`);
    } finally {
      FOREST_LOOP_ON.on = true;
    }
  });
});

describe('the no-drop rule\'s waivers cannot be borrowed (Sol\'s round 2 on #416)', () => {
  const L = buildJourney(1);
  const swap = (f: (e: Level['spawns']['enemies'][number]) => Level['spawns']['enemies'][number]): Level => ({ ...L, spawns: { ...L.spawns, enemies: L.spawns.enemies.map(f) } });
  const at300 = L.spawns.enemies.find((e) => e.groupId === 300)!.ambush!.at;
  it('seed 1: unmutated, no problems', () => {
    expect(noDropProblems(L, 1).problems).toEqual([]);
  });
  it('seed 1: SOL\'s MUTATION — group 232\'s 2106 replaced by a NEW id at the same 2.312 m hide, carrying a 4.29 m trigger — is caught', () => {
    const P = noDropProblems(swap((e) => (e.id === 2106 ? { ...e, id: 99106, ambush: { ...e.ambush!, at: { ...at300 } } } : e)), 1).problems;
    console.log(`FOREST LOOP mutation 1: ${P.join(' | ')}`);
    expect(P.some((p) => /member 99106 is not an approved hide/.test(p))).toBe(true);
    expect(P.some((p) => /member 99106 carries trigger/.test(p))).toBe(true);
  });
  it('seed 1: an approved id given a second trigger is caught; an approved id moved off its spot is caught', () => {
    const P1 = noDropProblems(swap((e) => (e.id === 2106 ? { ...e, ambush: { ...e.ambush!, at: { ...at300 } } } : e)), 1).problems;
    expect(P1.some((p) => /member 2106 carries trigger/.test(p))).toBe(true);
    const P2 = noDropProblems(swap((e) => (e.id === 2105 ? { ...e, pos: { ...e.pos, x: e.pos.x - 3 } } : e)), 1).problems;
    expect(P2.some((p) => /hide 2105 at .* off its approved/.test(p))).toBe(true);
  });
  it('seed 1: SOL\'s ROUND 3 — a waived trigger moved 4.9 cm (inside the tolerance) is measured where it is: over its pin, caught', () => {
    const P = noDropProblems(swap((e) => (e.id === 2202 ? { ...e, ambush: { ...e.ambush!, at: { ...e.ambush!.at, x: -10.907653, z: 572.99399 } } } : e)), 1).problems;
    console.log(`FOREST LOOP round 3, probe 1: ${P.join(' | ')}`);
    expect(P.some((p) => /member 2202's trigger drops/.test(p))).toBe(true);
  });
  it('seed 1: SOL\'s ROUND 3 — a waived trigger lowered 6 m (only its y changed) is caught', () => {
    const P = noDropProblems(swap((e) => (e.id === 2106 ? { ...e, ambush: { ...e.ambush!, at: { ...e.ambush!.at, y: 41.8 } } } : e)), 1).problems;
    expect(P.some((p) => /member 2106 carries trigger/.test(p))).toBe(true);
  });
  it('seed 1: SOL\'s ROUND 4 — a waived trigger\'s y, or a waived hide\'s y, set to NaN is caught', () => {
    const P1 = noDropProblems(swap((e) => (e.id === 2300 || e.id === 2301 ? { ...e, ambush: { ...e.ambush!, at: { ...e.ambush!.at, y: Number.NaN } } } : e)), 1).problems;
    expect(P1.some((p) => /member 2300 has a coordinate that is not finite/.test(p))).toBe(true);
    expect(P1.some((p) => /member 2301 has a coordinate that is not finite/.test(p))).toBe(true);
    const P2 = noDropProblems(swap((e) => (e.id === 2301 ? { ...e, pos: { ...e.pos, y: Number.NaN } } : e)), 1).problems;
    expect(P2.some((p) => /member 2301 has a coordinate that is not finite/.test(p))).toBe(true);
    // (and an ordinary group's NaN too — it would pass every drop comparison)
    const P3 = noDropProblems(swap((e) => (e.id === 2313 ? { ...e, ambush: { ...e.ambush!, at: { ...e.ambush!.at, x: Number.NaN } } } : e)), 1).problems;
    expect(P3.some((p) => /group 302: member 2313 has a coordinate that is not finite/.test(p))).toBe(true);
  });
  it('seed 1: THE SELF-ADVERSARIAL SET — every way to borrow a waiver is caught', () => {
    const cases: [string, (e: Level['spawns']['enemies'][number]) => Level['spawns']['enemies'][number], RegExp][] = [
      ['a waived trigger raised 3 m', (e) => (e.id === 2105 ? { ...e, ambush: { ...e.ambush!, at: { ...e.ambush!.at, y: e.ambush!.at.y + 3 } } } : e), /member 2105 carries trigger/],
      ['a waived trigger moved 1 m', (e) => (e.id === 2300 ? { ...e, ambush: { ...e.ambush!, at: { ...e.ambush!.at, x: e.ambush!.at.x + 1 } } } : e), /member 2300 carries trigger/],
      ['a waived trigger widened', (e) => (e.id === 101 ? { ...e, ambush: { ...e.ambush!, radius: e.ambush!.radius + 2 } } : e), /member 101 carries trigger/],
      ['a waived hide moved 2 m', (e) => (e.id === 2203 ? { ...e, pos: { ...e.pos, z: e.pos.z + 2 } } : e), /hide 2203 at .* off its approved/],
      ['a waived hide raised 1 m', (e) => (e.id === 2201 ? { ...e, pos: { ...e.pos, y: e.pos.y + 1 } } : e), /hide 2201 at .* off its approved/],
      ['a waived hide lowered 1 m', (e) => (e.id === 2301 ? { ...e, pos: { ...e.pos, y: e.pos.y - 1 } } : e), /hide 2301 at .* off its approved/],
      ['a waived hide re-IDed to a new id', (e) => (e.id === 102 ? { ...e, id: 9102 } : e), /member 9102 is not an approved hide/],
      ['two waived hides swap ids', (e) => (e.id === 2105 ? { ...e, id: 2106 } : e.id === 2106 ? { ...e, id: 2105 } : e), /hide 210[56] at .* off its approved/],
      ['a waived member moved to an ordinary group', (e) => (e.id === 2106 ? { ...e, groupId: 999 } : e), /group 999: (hide 2106|trigger)/],
      ['a waived member moved to another waived group', (e) => (e.id === 2106 ? { ...e, groupId: 300 } : e), /group 300 .*member 2106 (is not an approved hide|carries trigger)/],
    ];
    for (const [name, f, want] of cases) {
      const P = noDropProblems(swap(f), 1).problems;
      if (!P.some((p) => want.test(p))) throw new Error(`${name}: not caught (${P.join(' | ') || 'no problems'})`);
    }
    // duplicating a waived hide: the same spawn twice
    const dup: Level = { ...L, spawns: { ...L.spawns, enemies: [...L.spawns.enemies, { ...L.spawns.enemies.find((e) => e.id === 2105)! }] } };
    expect(noDropProblems(dup, 1).problems.some((p) => /hide 2105 appears 2 times/.test(p))).toBe(true);
  });
  it('seed 1: an ordinary group with a second trigger is checked at both', () => {
    const P = noDropProblems(swap((e) => (e.id === 2314 ? { ...e, ambush: { ...e.ambush!, at: { ...at300 } } } : e)), 1).problems;
    expect(P.some((p) => /group 302: trigger \(59\.50, -385\.80\)/.test(p))).toBe(true);
  });
});

describe('every forest-loop height is grounded on the FINAL terrain (Sol\'s round 2 on #424: the run gap\'s crease fix)', () => {
  // (the placement search reads the ground before the crease fix to CHOOSE its spots; every emitted Y — canes, posts, triggers —
  // stands on the final ground, ±1 cm, on seeds 1–3. Measured on what STANDS on the level: later steps — the open brook — take canes
  // away with the ground they move, and the loop's plan still lists them. Each one missing is on the stretch's list of what was removed.)
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: every loop decor item, post and trigger at the final ground's height (±1 cm)`, { timeout: 600000 }, () => {
      const L = buildJourney(seed);
      const { loop } = loopParts(L);
      const hf = new Heightfield(L.terrain);
      const off: string[] = [];
      // (the ground before the brook: it leaves a cane standing where it moved the ground by 2 cm at most)
      const heights = Array.from(L.terrain.heights);
      for (const e of FOREST_BROOK_OF.get(L)?.edited ?? []) heights[e.i] = e.was;
      const before = new Heightfield({ ...L.terrain, heights });
      const byId = new Map(L.decor.map((d) => [d.id, d]));
      const removed = new Map((STRETCH_OF.get(L)?.replaced ?? []).filter((q) => q.kind === 'decor' && q.removed).map((q) => [q.id, q.by]));
      const taken: Record<string, number> = {};
      loop.decor.forEach((d, i) => {
        const id = loop.applied!.decor[0] + i;
        const stands = byId.get(id);
        const by = removed.get(id);
        const name = `${d.kind} #${id} (${d.pos.x}, ${d.pos.z})`;
        if (!stands) {
          if (by) taken[by] = (taken[by] ?? 0) + 1;
          else off.push(`${name} is not on the level, and no step says it removed it`);
          return;
        }
        const { x, y, z } = stands.pos;
        const ground = hf.height(x, z);
        const was = before.height(x, z);
        if (stands.kind !== d.kind || Math.hypot(x - d.pos.x, z - d.pos.z) > 1e-3) off.push(`${name}: #${id} is a ${stands.kind} at (${x}, ${z})`);
        else if (Math.abs(y - ground) > 0.01 && !(Math.abs(y - was) <= 0.01 && Math.abs(ground - was) <= 0.02)) off.push(`${name} at ${y} — ground ${ground.toFixed(3)}`);
      });
      for (const sq of loop.squads)
        for (const m of sq.members) {
          if (Math.abs(m.pos.y - hf.height(m.pos.x, m.pos.z)) > 0.01) off.push(`${sq.key} post (${m.pos.x.toFixed(2)}, ${m.pos.z.toFixed(2)}) at ${m.pos.y.toFixed(3)}`);
          if (m.ambush && Math.abs(m.ambush.at.y - hf.height(m.ambush.at.x, m.ambush.at.z)) > 0.01) off.push(`${sq.key} trigger at ${m.ambush.at.y.toFixed(3)}`);
        }
      console.log(`FOREST LOOP seed ${seed}: ${loop.decor.length} decor, ${loop.squads.reduce((a, s) => a + s.members.length, 0)} posts on the final ground; taken off the level ${JSON.stringify(taken)}; off: ${off.length}`);
      expect(off).toEqual([]);
      // (13 by the brook and 27 or 28 by the yard's grove, which stands where the old row was: anybody else, or many more, shows here)
      const MAY_TAKE: Record<string, number> = { 'the open brook': 25, [YARD_GROVE_BY]: 35 };
      expect(Object.entries(taken).filter(([by, n]) => n > (MAY_TAKE[by] ?? 0))).toEqual([]);
    });
});
