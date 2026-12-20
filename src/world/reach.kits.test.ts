// The per-leg reach kits: every containment pass (the reach flood, the air caps, the rims) judges a hard line with the
// kit of the leg its arena belongs to — the Phase ability's longer air and lip reach only where the player has it
// (the Hollow Ronin's bell, A3, grants it: leg 4 on). Mirrors of MOTOR_REACH.airPhase / lipPhase (main @ 2f60e24).
import { describe, expect, it } from 'vitest';
import { arenaKit, buildAscentPreview, containmentReport, KIT_BASE, KIT_PHASE, kitForLeg, PHASE_LEG, safeRise } from './relief';
import { ascentJourneyDraft } from './relief.draft';

describe('the reach kits', () => {
  it('Phase reaches farther, never less: air, lip and safe rise', () => {
    expect(PHASE_LEG).toBe(4);
    expect(kitForLeg(3)).toBe(KIT_BASE);
    expect(kitForLeg(4)).toBe(KIT_PHASE);
    expect(KIT_PHASE.airMax).toBeCloseTo(37.91, 2);
    expect(KIT_PHASE.airAny(0, 'solid')).toBeCloseTo(34.99, 2); // level long jump with two air steps
    expect(KIT_BASE.airAny(0, 'solid')).toBeCloseTo(24.45, 2);
    expect(KIT_PHASE.lip(12)).toBeCloseTo(6.69, 2); // the Phase lip holds 6.69 out to 10 m, 6.57 at 20
    expect(KIT_BASE.lip(12)).toBeCloseTo(5.89, 2);
    expect(KIT_PHASE.lip(36)).toBeCloseTo(5.24, 2);
    expect(KIT_BASE.lip(36)).toBe(-Infinity);
    expect(KIT_PHASE.lip(40)).toBe(-Infinity);
    for (const rise of [-6, -4, -1, 0, 1, 2, 3, 3.5, 4, 4.5])
      for (const onto of ['solid', 'terrain'] as const) expect(KIT_PHASE.airAny(rise, onto)).toBeGreaterThanOrEqual(KIT_BASE.airAny(rise, onto));
    for (let d = 0; d < 45; d += 0.5) expect(KIT_PHASE.lip(d)).toBeGreaterThanOrEqual(KIT_BASE.lip(d));
    for (let gap = 0; gap < 45; gap += 1) expect(KIT_PHASE.safeRise(gap)).toBeGreaterThanOrEqual(safeRise(gap));
    expect(KIT_PHASE.safeRise(30)).toBeGreaterThan(safeRise(30)); // 30 m: no long jump without Phase, one with it
  });

  it("every journey line is judged with its leg's kit (Phase on leg 4's lines: the gorge and the summit); forcing Phase on A3 widens its reach", () => {
    const L = ascentJourneyDraft();
    const A3 = L.stops.find((s) => s.id === 'A3')!;
    expect(arenaKit(L, A3)).toBe(KIT_BASE); // A3's court belongs to leg 3
    expect(arenaKit(L, L.stops.find((s) => s.id === 'A4')!)).toBe(KIT_PHASE);
    const p = buildAscentPreview(L, 1);
    const base = containmentReport(p.level, L, p.info);
    // (leg 4's lines with Phase — the player has it on leg 4: the gorge's `slot4` and the temple's `summit` (the mountain
    // behind the hall must hold against Phase); every other line without)
    expect(base.map((c) => c.kit)).toEqual(base.map((c) => (c.arena === 'slot4' || c.arena === 'summit' ? 'phase' : 'base')));
    expect(base.some((c) => c.arena === 'slot4')).toBe(true);
    expect(base.some((c) => c.arena === 'summit')).toBe(true);
    const ph = containmentReport(p.level, L, p.info, { kitFor: (id) => (id === 'A3' ? KIT_PHASE : undefined) });
    const b3 = base.find((c) => c.arena === 'A3')!;
    const p3 = ph.find((c) => c.arena === 'A3')!;
    expect(p3.kit).toBe('phase');
    expect(p3.reached).toBeGreaterThanOrEqual(b3.reached);
    // (the air pair's reach is judged with the Phase table: at least the base reach where one is reported)
    if (b3.air && p3.air) expect(p3.air.reach).toBeGreaterThanOrEqual(b3.air.reach);
    // the other lines are untouched
    for (const id of ['A1', 'A2', 'slot']) expect(JSON.stringify({ ...ph.find((c) => c.arena === id), mask: 0 })).toBe(JSON.stringify({ ...base.find((c) => c.arena === id), mask: 0 }));
  }, 600_000);
});
