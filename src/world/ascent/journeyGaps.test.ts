// THE JOURNEY's GAPS AND CREASES AT THE GORGE beside the Ronin's court (the lead's crease ruling; found by the movement
// reviewer testing the unstuck net): (1) the far broken-bridge stub stood 0.60 m off the west run-rock's runnable face — a
// gap narrower than a body, it hung on both edges in mid-air; it now stands 1.4 m off (a body falls clean through); (2) both
// run-rocks' OUTER faces stood proud of the 75–80° gorge walls they are built into — a V along their whole length that held
// a dropped body in the air and a player mashing jump (main too): each rock is widened 1.5 m on its outer side, to the flat
// cliff top (at its south end, where the rock stands in the gorge, onto flat floor). THE PROOF is a real body: dropped every
// 0.25 m along both outer faces and round both ends (`bodySurvey`: 16 headings, a jump, letting go, a held mantle) — never
// stuck; and the movement coder's LOOP (hold forward into the face 1 s, then forward + jump held, jump pressed every 10 ticks,
// dodge every 30, 11 s) every 1 m along both faces and at both ends of each rock — never HELD (the lead's measure: over the
// last 8 s inside a 1 m disc with under 20 % of it grounded, AND ENCLOSED — fewer than 5 of 8 walk-out headings open from
// his last grounded pose: the net's probe, `enclosed` / `openHeadings` from src/mechanics/player/enclosure); and, as a HARD
// assertion on the original measure, never CONFINED (8 s in the disc, under 20 % grounded) except at the named walk-away
// spots in `WALK_AWAY`, each with its open-heading count — a new confined loop fails the test. By DEFAULT seed 1 (the loop every 2 m and at the ends); in the
// LONG FORM (`JOURNEY_LONG=1`) seeds 1–3 with the loop every 1 m, and a body in every hit of the gap rule (`validateLevel`'s
// pairs under 0.8 m: never run on the journey before; 64 hits on seed 1, only the stub held one).
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../core/contract';
import type { Box3 } from '../../core/math';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { bodySurvey } from '../bodySurvey';
import { enclosed, openHeadings } from '../../mechanics/player/enclosure';
import { longForm } from '../journey/mode';
import { slotFaces } from '../relief';
import { validateLevel } from '../validate';
import { buildJourney, JOURNEY_PARTS } from './journey';

const T = { timeout: 1_800_000 };
type Motor = { pos: { x: number; y: number; z: number }; vel?: { x: number; y: number; z: number }; grounded: boolean };
/** every loop CONFINED (the last 8 s inside a 1 m disc, under 20 % grounded), with its start key and open-heading count */
type Candidate = { key: string; open: number; line: string };
/** a loop start's EXACT key — x, z and yaw as numbers, never rounded (Sol: a rounded yaw let a nearby start inherit an
 *  exception); rounding is for the log only */
const startKey = (st: { x: number; z: number; yaw: number }): string => JSON.stringify([st.x, st.z, st.yaw]);
const candidates: Candidate[] = [];
/** THE NAMED EXCEPTIONS (Sol's review of #412): confined loops verified as WALK-AWAY cases — a man jumping at a plain bank
 *  he walks away from. Each is listed by seed and start with the fewest open headings it may read; ANY other confined loop
 *  fails the test, and so does a listed one reading fewer. Seed 3, from the east side heading west: pressed into the bank
 *  where the widened WEST rock's top (63.00) meets the cliff (66.3 on seed 3); 7 of 8 open from his last grounded pose
 *  on the rock top (the net's `openHeadings`) — the movement coder's acceptance of 268a706e: 0 enclosed beside the rocks. */
const WALK_AWAY: Record<number, Map<string, number>> = {
  3: new Map([445.5, 446.5, 448.5, 460.5, 461.5, 462.5].map((z) => [startKey({ x: 20.3, z, yaw: -Math.PI / 2 }), 7])),
};
/** problems with confined loops of `seed`: [] when every one is a named walk-away case (EXACT start) reading at least its
 *  open count */
function confinedProblems(seed: number, list: Candidate[] = candidates): string[] {
  const allowed = WALK_AWAY[seed] ?? new Map<string, number>();
  const out: string[] = [];
  for (const c of list) {
    const min = allowed.get(c.key);
    if (min === undefined) out.push(`confined, not a named walk-away case: ${c.line}`);
    else if (c.open < min) out.push(`confined, a named walk-away case now reading ${c.open} < ${min} open: ${c.line}`);
  }
  return out;
}
const gorgeOf = (l: Level) => (JOURNEY_PARTS.get(l)!.legs.find((s) => s.leg === 3)!.checks as { gorge: { west: Box3; east: Box3 } }).gorge;

/** the movement coder's loop from each start; returns the starts that end HELD */
function loopHeld(level: Level, starts: { x: number; z: number; yaw: number }[]): string[] {
  const sim = new Sim(level);
  const p = createPlayer({ spawn: { x: 0, y: 100, z: 0 }, yaw: 0 });
  sim.add(p);
  const m = (p as unknown as { motor: Motor }).motor;
  const held: string[] = [];
  for (const st of starts) {
    Object.assign(m.pos, { x: st.x, y: sim.physics.terrain.height(st.x, st.z) + 0.6, z: st.z });
    if (m.vel) Object.assign(m.vel, { x: 0, y: 0, z: 0 });
    for (let k = 0; k < 3; k++) sim.step(emptyInput(), FIXED_DT);
    const xs: number[] = [], zs: number[] = [];
    let grounded = 0;
    let last: { x: number; y: number; z: number } | null = null;
    for (let k = 0; k < 660; k++) {
      const i = emptyInput();
      i.move = { x: 0, y: 1 };
      i.cameraYaw = st.yaw;
      const d = i.down as Record<string, boolean>, pr = i.pressed as Record<string, boolean>;
      if (k >= 60) { d.jump = true; if ((k - 60) % 10 === 0) pr.jump = true; if ((k - 60) % 30 === 0) d.dodge = pr.dodge = true; }
      sim.step(i, FIXED_DT);
      if (k >= 180) { xs.push(m.pos.x); zs.push(m.pos.z); if (m.grounded) { grounded++; last = { ...m.pos }; } }
    }
    const cx = xs.reduce((a, b) => a + b, 0) / xs.length, cz = zs.reduce((a, b) => a + b, 0) / zs.length;
    const r = Math.max(...xs.map((x, i) => Math.hypot(x - cx, zs[i] - cz)));
    if (r > 0.5 || grounded / xs.length >= 0.2) continue;
    // HELD = also ENCLOSED: from his last grounded pose in the window (or the ground under him), fewer than 5 of 8 open
    const start = last ?? { x: m.pos.x, y: sim.physics.groundHeight(m.pos.x, m.pos.z, m.pos.y + 0.1).y, z: m.pos.z };
    const open = openHeadings(sim.physics, start);
    const line = `from (${st.x}, ${st.z}) yaw ${st.yaw.toFixed(2)}: within ${r.toFixed(2)} m at (${m.pos.x.toFixed(2)}, ${m.pos.y.toFixed(2)}, ${m.pos.z.toFixed(2)}), grounded ${((100 * grounded) / xs.length).toFixed(0)} %, open ${open} / 8 from (${start.x.toFixed(2)}, ${start.y.toFixed(2)}, ${start.z.toFixed(2)})`;
    candidates.push({ key: startKey(st), open, line });
    if (enclosed(sim.physics, start)) held.push(line);
  }
  return held;
}

/** starts for the loop: on the cliff top 2 m out from each outer face every `step` m, facing it; and round both ends of
 *  each rock (from beyond the end, facing it, at its outer edge, its middle and its inner face) */
function loopStarts(g: { west: Box3; east: Box3 }, step: number) {
  const out: { x: number; z: number; yaw: number }[] = [];
  for (let z = g.west.min.z + 0.5; z <= g.west.max.z - 0.5; z += step) out.push({ x: g.west.min.x - 2, z, yaw: Math.PI / 2 });
  for (let z = g.east.min.z + 0.5; z <= g.east.max.z - 0.5; z += step) out.push({ x: g.east.max.x + 2, z, yaw: -Math.PI / 2 });
  for (const b of [g.west, g.east])
    for (const x of [b.min.x + 0.3, (b.min.x + b.max.x) / 2, b.max.x - 0.3]) out.push({ x, z: b.min.z - 2, yaw: 0 }, { x, z: b.max.z + 2, yaw: Math.PI });
  return out;
}

/** the survey areas: each rock's outer face, its whole length and round both ends */
const faceAreas = (g: { west: Box3; east: Box3 }) => [
  ['the west rock\'s outer face', { x0: g.west.min.x - 2.5, x1: g.west.min.x + 0.75, z0: g.west.min.z - 2, z1: g.west.max.z + 2 }],
  ['the east rock\'s outer face', { x0: g.east.max.x - 0.75, x1: g.east.max.x + 2.5, z0: g.east.min.z - 2, z1: g.east.max.z + 2 }],
] as const;

describe("the gorge beside the Ronin's court: no crease holds a body", () => {
  it('the named walk-away exceptions match EXACT starts only: a nearby yaw or position is not excused', () => {
    const W = -Math.PI / 2;
    const at = (x: number, z: number, yaw: number, open = 7): Candidate => ({ key: startKey({ x, z, yaw }), open, line: `(${x}, ${z}) yaw ${yaw}` });
    expect(confinedProblems(3, [at(20.3, 445.5, W)])).toEqual([]); // the named spot itself
    expect(confinedProblems(3, [at(20.3, 445.5, W + 0.003)])[0]).toMatch(/not a named walk-away case/); // Sol's nearby yaw
    expect(confinedProblems(3, [at(20.3 + 1e-9, 445.5, W)])[0]).toMatch(/not a named walk-away case/);
    expect(confinedProblems(3, [at(20.3, 445.5, W, 6)])[0]).toMatch(/now reading 6 < 7/);
    expect(confinedProblems(1, [at(20.3, 445.5, W)])[0]).toMatch(/not a named walk-away case/); // (seed 1 names none)
  });

  it('seed 1: the stub 1.4 m off; both rocks widened 1.5 m on their outer sides, the runnable faces where they were; a real body never stuck along either outer face, and the loop never held', T, () => {
    const l = buildJourney(1);
    const g = gorgeOf(l);
    const raw = Object.fromEntries(slotFaces().map((f) => [f.side, f.box])) as { west: Box3; east: Box3 };
    // the runnable inner faces, the tops and the ends untouched; the outer faces 1.5 m out
    expect([g.west.max.x, g.east.min.x, g.west.max.y, g.east.max.y, g.west.min.z, g.west.max.z, g.east.min.z, g.east.max.z]).toEqual([raw.west.max.x, raw.east.min.x, raw.west.max.y, raw.east.max.y, raw.west.min.z, raw.west.max.z, raw.east.min.z, raw.east.max.z]);
    expect(g.west.min.x).toBeCloseTo(raw.west.min.x - 1.5, 6);
    expect(g.east.max.x).toBeCloseTo(raw.east.max.x + 1.5, 6);
    const stub = l.solids.find((s) => s.tag === 'broken-bridge' && s.box.min.z < g.west.max.z && s.box.max.z > g.west.max.z)!;
    expect(stub.box.min.x - g.west.max.x).toBeCloseTo(1.4, 6); // (not 0.6: the first crease)
    const r = bodySurvey(l, { x0: g.west.max.x - 1, x1: stub.box.max.x + 0.5, z0: stub.box.min.z - 1, z1: stub.box.max.z + 1 }, 0.25);
    console.log(`gorge, the stub's gap: ${r.drops} drops, stuck ${r.stuck.length}`);
    expect(r.stuck).toEqual([]);
    for (const [name, area] of faceAreas(g)) {
      const s = bodySurvey(l, area, 0.25);
      console.log(`gorge, ${name}: ${s.drops} drops, stuck ${s.stuck.length}${s.stuck.length ? ': ' + s.stuck.join(' | ') : ''}`);
      expect(s.drops).toBeGreaterThan(400);
      expect(s.stuck).toEqual([]);
    }
    const starts = loopStarts(g, longForm() ? 1 : 2);
    const held = loopHeld(l, starts);
    console.log(`gorge, the loop: ${starts.length} starts, held ${held.length}; confined ${candidates.length}${candidates.length ? ': ' + candidates.map((c) => c.line).join(' | ') : ''}`);
    const confined = confinedProblems(1);
    candidates.length = 0;
    expect(confined).toEqual([]); // (the HARD assertion on the original measure: confined and not a named walk-away case)
    expect(held).toEqual([]);
  });

  if (longForm())
    for (const seed of [1, 2, 3])
      it(`seed ${seed}: both outer faces (a body every 0.25 m, the loop every 1 m and at the ends), and a real body in every hit of the gap rule — never stuck, never held`, T, () => {
        const l = buildJourney(seed);
        const g = gorgeOf(l);
        const stuck: string[] = [];
        for (const [name, area] of faceAreas(g)) stuck.push(...bodySurvey(l, area, 0.25).stuck.map((s) => `${name}: ${s}`));
        const held = loopHeld(l, loopStarts(g, 1));
        const hits = validateLevel(l, { squadMin: 1, minCourtyard: 24, enclosure: false, gateRules: false, trunks: 'plain' }).filter((m) => / gap \(bodies wedge/.test(m));
        for (const m of hits) {
          const [, a, b] = m.match(/solids (\d+) .* and (\d+) /) ?? [];
          const A = l.solids.find((s) => s.id === Number(a))!.box, B = l.solids.find((s) => s.id === Number(b))!.box;
          const xs = [Math.max(A.min.x, B.min.x), Math.min(A.max.x, B.max.x)], zs = [Math.max(A.min.z, B.min.z), Math.min(A.max.z, B.max.z)];
          const area = { x0: Math.min(...xs) - 0.75, x1: Math.max(...xs) + 0.75, z0: Math.min(...zs) - 0.75, z1: Math.max(...zs) + 0.75 };
          stuck.push(...bodySurvey(l, area, (area.x1 - area.x0) * (area.z1 - area.z0) > 60 ? 0.5 : 0.25).stuck.map((s) => `${m}: ${s}`));
        }
        console.log(`seed ${seed}: ${hits.length} gap hits; stuck ${stuck.length}, held ${held.length}; confined ${candidates.length}${candidates.length ? ': ' + candidates.map((c) => c.line).join(' | ') : ''}`);
        const confined = confinedProblems(seed);
        const listed = [...(WALK_AWAY[seed]?.keys() ?? [])].filter((k) => !candidates.some((c) => c.key === k));
        candidates.length = 0;
        expect(confined).toEqual([]); // (the HARD assertion: confined ≥ 8 s under 20 % grounded, and not a named walk-away case)
        if (listed.length) console.log(`seed ${seed}: named walk-away cases no longer confined (fine; prune the list): ${listed.join(', ')}`);
        expect(stuck).toEqual([]);
        expect(held).toEqual([]);
      });
  else it.skip('seeds 1–3, both faces at full density and every gap hit: the long form only (JOURNEY_LONG=1)', () => {});
});
