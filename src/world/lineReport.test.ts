// The per-leg containment report (the lead's item 2, agreed with the structures coder): every hard line judged with its
// leg's kit, and the ward check — "nothing leaves with gate + wards solid" — with a mutation (a missing ward slab).
import { describe, expect, it } from 'vitest';
import { box3 } from '../core/math';
import { buildAscentPreview, containmentReport, lineReport, lineReportText, rimReachProblems, rimReachText } from './relief';
import { ascent1ADraft, ascentJourneyDraft } from './relief.draft';

describe('the per-leg containment report', () => {
  const L = ascentJourneyDraft();
  const p = buildAscentPreview(L, 1);
  it("every line on the journey, each with its leg's kit; none crossed", () => {
    const rs = lineReport(p.level, L, p.info, 1);
    for (const r of rs) console.log(lineReportText(r));
    const by = new Map(rs.map((r) => [r.line, r]));
    for (const id of ['A1', 'A2', 'A3', 'slot', 'slot4']) expect(by.has(id), id).toBe(true);
    expect(by.get('slot4')!.kit).toBe('phase');
    expect(by.get('slot4')!.leg).toBe(4);
    expect(by.get('A3')!.kit).toBe('base');
    for (const id of ['A1', 'A2', 'A3']) expect(by.get(id)!.margin).toBeGreaterThan(8.2);
    expect(by.get('slot')!.margin).toBeNull();
    for (const r of rs) {
      expect(r.crossed, lineReportText(r)).toBe(false);
      if (r.air) expect(r.air.leak || r.air.slack <= 0, lineReportText(r)).toBe(false);
      if (r.lip) expect(r.lip.slack, lineReportText(r)).toBeGreaterThan(0);
    }
  }, 600_000);
  it('the ward check: a ring of wards round A3 holds; a missing slab is caught', () => {
    const a3 = L.stops.find((s) => s.id === 'A3')!;
    const P = a3.pad!;
    const top = a3.y + 14;
    const lo = a3.y - 3;
    const ring = (gapSide: string | null) =>
      [
        ['s', box3(P.x0 - 0.4, lo, P.z0 - 0.4, P.x1 + 0.4, top, P.z0)],
        ['n', box3(P.x0 - 0.4, lo, P.z1, P.x1 + 0.4, top, P.z1 + 0.4)],
        ['w', box3(P.x0 - 0.4, lo, P.z0, P.x0, top, P.z1)],
        ['e', box3(P.x1, lo, P.z0, P.x1 + 0.4, top, P.z1)],
      ]
        .filter(([sd]) => sd !== gapSide)
        .map(([, b]) => b as ReturnType<typeof box3>);
    const shut = lineReport(p.level, L, p.info, 1, { walls: [{ arena: 'A3', boxes: ring(null) }] }).find((r) => r.line === 'A3-ward')!;
    console.log(lineReportText(shut));
    expect(shut.crossed, lineReportText(shut)).toBe(false);
    const open = lineReport(p.level, L, p.info, 1, { walls: [{ arena: 'A3', boxes: ring('n') }] }).find((r) => r.line === 'A3-ward')!;
    console.log(lineReportText(open));
    expect(open.crossed, 'a missing north slab lets the flood out by the great stair').toBe(true);
  }, 600_000);
  // THE FORT CASE (the lead, 2026-12-19: the report "crossed" the tight valley at (12, −176) from the fort's south walk;
  // the real motor: 0 of 80 — the toe behind the curtain rises 60–70° and a body slides back): a face is slid down, never
  // stood on. With the fort's south walk and SE tower as solids on the 1A preview's fort ground, the valley is NOT crossed;
  // a synthetic walkable 30° toe in the same place IS.
  it('the fort case: a 60–70° toe behind the south curtain holds no stand; a walkable 30° toe is a way out', () => {
    const LA = ascent1ADraft();
    const fort = () => {
      const q = buildAscentPreview(LA, 1);
      let id = 1e6;
      const add = (x0: number, z0: number, x1: number, z1: number, top: number, tag: string) =>
        q.level.solids.push({ id: id++, box: box3(x0, 5.5, z0, x1, top, z1), material: 'stone', tag } as (typeof q.level.solids)[number]);
      add(-18, -162, 10, -160, 12, 'fort-wall'); // the south curtain's walk (+6)
      add(-18, -162, 10, -161.4, 13, 'fort-parapet'); // its 0.6 m parapet (+7): a body stands on it
      add(10, -162, 16, -156, 15, 'fort-tower'); // the SE tower (+9)
      return q;
    };
    const q1 = fort();
    const v1 = containmentReport(q1.level, LA, q1.info).find((c) => c.arena === 'valley');
    expect(v1, 'the 1A preview has the tight valley').toBeDefined();
    expect(v1!.crossed, `real toe: ${v1!.trail}`).toBe(false);
    const q2 = fort();
    const t = q2.level.terrain;
    for (let r = 0; r < t.rows; r++)
      for (let c = 0; c < t.cols; c++) {
        const x = t.originX + c * t.cellSize;
        const z = t.originZ + r * t.cellSize;
        if (x >= 0 && x <= 14 && z >= -184 && z <= -164) t.heights[r * t.cols + c] = 4.5 + (-164 - z) * Math.tan((30 * Math.PI) / 180);
      }
    const v2 = containmentReport(q2.level, LA, q2.info).find((c) => c.arena === 'valley')!;
    expect(v2.crossed, 'a walkable 30° toe behind the curtain is a way out of the valley').toBe(true);
  }, 600_000);
  // THE FLIGHT BETWEEN (the lead 0885d5c6: A1's pair from the fort's north parapet to a gate-stairs step beyond seal 1,
  // 24 m off — the motor 0 / 10: the escarpment, and the seal, stand between): a pair counts only if its flight is clear.
  // With the fort's parapet (reached from the court by its steps) and the step as solids on the 1A preview, the pair is
  // not reported; the same two points with the flight test off are — the flight test is what removes it.
  it('the flight between: the parapet → stair-step pair is no pair over the escarpment; without the flight test it is', () => {
    const LA = ascent1ADraft();
    const q = buildAscentPreview(LA, 1);
    let id = 2e6;
    const add = (x0: number, z0: number, x1: number, z1: number, top: number, tag: string) =>
      q.level.solids.push({ id: id++, box: box3(x0, top - 1, z0, x1, top, z1), material: 'stone', tag } as (typeof q.level.solids)[number]);
    add(-18, -118.6, -6, -118, 13, 'fort-parapet'); // the north parapet (+7): a 0.6 m top a body stands on
    add(-18, -120, -6, -118.6, 12, 'fort-wall'); // its walk (+6), reached from the court by 1.5 m steps
    add(-10, -126, -6, -124, 7.5, 'rubble');
    add(-10, -124, -6, -122, 9, 'rubble');
    add(-10, -122, -6, -120, 10.5, 'rubble');
    add(-40.5, -97.4, -35.5, -96.6, 13.5, 'temple-step'); // a gate-stairs step beyond seal 1, over the stair's ground
    const isPair = (c: { lip: { S: number[]; T: number[]; slack: number } | null }) =>
      !!c.lip && c.lip.slack < 0 && c.lip.S[2] > -122 && c.lip.S[2] < -115 && c.lip.T[0] < -34 && c.lip.T[2] > -100 && c.lip.T[2] < -95;
    const on = containmentReport(q.level, LA, q.info).find((c) => c.arena === 'A1')!;
    expect(isPair(on), `with the flight test: ${JSON.stringify(on.lip)}`).toBe(false);
    const off = containmentReport(q.level, LA, q.info, { noFlightTest: true }).find((c) => c.arena === 'A1')!;
    expect(isPair(off), `without it: ${JSON.stringify(off.lip)}`).toBe(true);
  }, 600_000);
  // MY RIMS ARE NO ONE'S GROUND (the lead's ruling on A3's entrance): on the journey preview (no arena solids) the
  // rims hold; a standable 1 m-deep top at the structures coder's gatehouse (64 = A3's floor + 12, 18.6 m off the rim
  // block) is caught — as on its built level, 7fd5883
  it("the rims: nothing standable within grab or drop reach of leg 3's rim block, river wall and west rim", () => {
    const LJ = ascentJourneyDraft();
    const q = buildAscentPreview(LJ, 1);
    // (one known pair, reported to the lead as its own item: seal 3's top over the stair is within air reach of the river
    // wall's north end — a way BACK from leg 4's side only; from the stair's near side the seal stands ≥ 8.2 m up)
    const own = rimReachProblems(q.level, LJ).filter((p) => !p.waived && !(p.rim === 'the river wall' && /^seal/.test(p.solid)));
    expect(own, JSON.stringify(own.slice(0, 4))).toEqual([]);
    q.level.solids.push({ id: 3e6, box: box3(39, 56, 488.6, 43, 64, 489.6), material: 'wood', tag: 'gatehouse-lintel' } as (typeof q.level.solids)[number]);
    // (with a reached set that leaves it out, the same top is WAIVED — listed by name, not counted)
    const w = rimReachProblems(q.level, LJ, { reachable: (id) => id !== 3e6 });
    expect(w.filter((p) => p.solid.startsWith('gatehouse-lintel')).every((p) => p.waived)).toBe(true);
    expect(rimReachText(w).some((l) => l.startsWith('WAIVED') && l.includes('gatehouse-lintel'))).toBe(true);
    const pr = rimReachProblems(q.level, LJ);
    expect(pr.some((p) => p.rim === 'the rim block' && p.solid.startsWith('gatehouse-lintel')), JSON.stringify(pr.slice(0, 3))).toBe(true);
    expect(pr.some((p) => p.rim === 'the river wall'), JSON.stringify(pr.slice(0, 3))).toBe(true);
  }, 600_000);
});
