// The per-leg containment report (the lead's item 2, agreed with the structures coder): every hard line judged with its
// leg's kit, and the ward check — "nothing leaves with gate + wards solid" — with a mutation (a missing ward slab).
import { describe, expect, it } from 'vitest';
import { box3 } from '../core/math';
import { buildAscentPreview, lineReport, lineReportText } from './relief';
import { ascentJourneyDraft } from './relief.draft';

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
});
