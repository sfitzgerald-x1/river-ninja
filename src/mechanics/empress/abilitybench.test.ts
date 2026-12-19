// ABILITIES BENCH (MEASURE=1 only): the Empress with her two guards against the bench bots carrying the production
// abilities — Berserk (X), Fire (R: tapped, or held to level 3), Phase (F: the invisible-stander) — and the ink beads.
// ROWS=decent,skilled,... and SEEDS_DECENT / SEEDS_SKILLED override the seed counts. No tuning: tables only.
import { describe, expect, it } from 'vitest';
import { fight, type FightOptions, type FightResult, type BotKind } from './bots';

const ENV: Record<string, string | undefined> = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const MEASURE = !!ENV.MEASURE;
const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const f1 = (x: number) => (Number.isNaN(x) ? 'n/a' : x.toFixed(1));
const f2 = (x: number) => (Number.isNaN(x) ? 'n/a' : x.toFixed(2));

const ROWS: Record<string, { kind: BotKind; o: FightOptions }> = {
  'base(berserk)': { kind: 'decent', o: { berserk: true } },
  'all(berserk+fireTap)': { kind: 'decent', o: { berserk: true, fire: 'tap' } },
  'all+fireL3': { kind: 'decent', o: { berserk: true, fire: 'charged' } },
  'all+phaseStander': { kind: 'decent', o: { berserk: true, fire: 'tap', phase: true } },
  'berserkRush': { kind: 'decent', o: { berserk: true, fire: 'tap', rush: true } },
  'rushBerserkOnly': { kind: 'decent', o: { berserk: true, rush: true } },
};

function row(label: string, kind: BotKind, o: FightOptions, seeds: number): string {
  const rs: FightResult[] = [];
  for (let s = 0; s < seeds; s++) rs.push(fight(kind, s, { ...o, maxTime: 180 }));
  const wins = rs.filter((r) => r.won);
  return (
    `ABENCH ${kind.padEnd(7)} ${label.padEnd(22)} won ${wins.length}/${seeds} · median win ${f1(median(wins.map((r) => r.t)))} s · pips lost ${f2(mean(rs.map((r) => r.pipsLost)))} a fight` +
    ` · casts started ${f2(mean(rs.map((r) => r.started)))} completed ${f2(mean(rs.map((r) => r.casts)))} broken ${f2(mean(rs.map((r) => r.breaks)))}` +
    ` · fires ${f2(mean(rs.map((r) => r.fires)))} phases ${f2(mean(rs.map((r) => r.phases)))} berserks ${f2(mean(rs.map((r) => r.berserks)))}` +
    ` · beads earned ${f2(mean(rs.map((r) => r.beadsEarned)))} taken ${f2(mean(rs.map((r) => r.beadsTaken)))} (pips healed ${f2(mean(rs.map((r) => r.beadsTaken)))})` +
    ` · bead window ${f2(mean(rs.map((r) => r.beadWindow)))} s, break window ${f2(mean(rs.map((r) => r.breakWindow)))} s a fight` +
    ` · her HP left when he lost (median) ${f1(median(rs.filter((r) => !r.won).map((r) => r.empressHp)))} · guards killed ${f2(mean(rs.map((r) => r.heaviesKilled)))}`
  );
}

describe.skipIf(!MEASURE)('abilities bench (MEASURE=1)', () => {
  it('rows', () => {
    const want = (ENV.ROWS ?? 'decent,skilled,spam').split(',');
    const sd = Number(ENV.SEEDS_DECENT ?? 40);
    const ss = Number(ENV.SEEDS_SKILLED ?? 20);
    const labels = (ENV.LABELS ?? Object.keys(ROWS).join(',')).split(',');
    for (const k of want) {
      if (k === 'spam') {
        console.log(row('spam(all granted)', 'spam', { berserk: true, fire: 'tap' }, ss));
        continue;
      }
      for (const label of labels) {
        const r = ROWS[label];
        console.log(row(label, k as BotKind, r.o, k === 'skilled' ? ss : sd));
      }
    }
    expect(true).toBe(true);
  }, 6 * 3600 * 1000);
});

describe('abilities bench smoke', () => {
  it('one short fight with every ability option runs and reports the bead meters', () => {
    const r = fight('decent', 0, { berserk: true, fire: 'charged', phase: true, maxTime: 20 });
    expect(r.t).toBeGreaterThan(0);
    expect(typeof r.fires).toBe('number');
  });
});
