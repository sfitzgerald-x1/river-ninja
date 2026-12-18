// The Dragon Empress fairness bench: bots driving the REAL player + REAL combat kit (bots.ts). Always-on: a small subset
// (spam loses, a skilled player beats her alone). MEASURE=1: the full cohorts (20 seeds each) — printed for the report.
import { describe, expect, it, vi } from 'vitest';
import { fight, type BotKind, type FightResult } from './bots';

vi.setConfig({ testTimeout: 1_800_000 });
const MEASURE = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.MEASURE === '1';

function summary(rs: FightResult[]): string {
  const won = rs.filter((r) => r.won);
  const ts = won.map((r) => r.t).sort((a, b) => a - b);
  const med = ts.length ? ts[Math.floor(ts.length / 2)] : NaN;
  const agg: Record<string, number> = {};
  for (const r of rs) for (const [k, v] of Object.entries(r.pipsBy)) agg[k] = (agg[k] ?? 0) + v;
  const winPips = won.map((r) => r.pipsLost);
  const breaks = rs.reduce((s, r) => s + r.breaks, 0);
  const casts = rs.reduce((s, r) => s + r.casts, 0);
  const minutes = rs.reduce((s, r) => s + r.t, 0) / 60;
  return (
    `won ${won.length}/${rs.length} (${((100 * won.length) / rs.length).toFixed(0)} %) · win time median ${isNaN(med) ? '—' : med.toFixed(0)} s` +
    ` [${ts.length ? `${ts[0].toFixed(0)}–${ts[ts.length - 1].toFixed(0)}` : '—'}] · pips lost in wins ≤ 2: ${winPips.filter((p) => p <= 2).length}/${won.length}` +
    ` · casts ${casts}, broken ${breaks} (${(breaks / Math.max(1e-9, minutes)).toFixed(1)} / min) · damage by ${JSON.stringify(agg)}` +
    ` · heavies killed ${rs.reduce((s, r) => s + r.heaviesKilled, 0)}`
  );
}

describe('fairness (always-on subset)', () => {
  it('SPAM loses (alone and with her heavies); a SKILLED player beats her alone', () => {
    const spam = [0, 1, 2].map((s) => fight('spam', s, { heavies: s % 2 === 0, maxTime: 60 }));
    expect(spam.filter((r) => r.won).length).toBe(0);
    const sk = [0, 1].map((s) => fight('skilled', s, { heavies: false, maxTime: 120 }));
    expect(sk.every((r) => r.won)).toBe(true);
  });
});

describe.skipIf(!MEASURE)('fairness cohorts (MEASURE=1): 20 seeded fights each', () => {
  it('spam / decent / skilled × alone / with her two heavies, and a stand-in berserk cohort', () => {
    const lines: string[] = [];
    for (const heavies of [false, true])
      for (const k of ['spam', 'decent', 'skilled'] as BotKind[]) {
        const rs = Array.from({ length: 20 }, (_, s) => fight(k, s, { heavies, maxTime: 180 }));
        lines.push(`${heavies ? 'with heavies' : 'alone      '} ${k.padEnd(8)} ${summary(rs)}`);
      }
    for (const k of ['decent', 'skilled'] as BotKind[]) {
      const rs = Array.from({ length: 20 }, (_, s) => fight(k, s, { heavies: true, berserk: true, maxTime: 180 }));
      lines.push(`with heavies + BERSERK ${k.padEnd(8)} ${summary(rs)} · berserks ${rs.reduce((s, r) => s + r.berserks, 0)}, hits deflected ${rs.reduce((s, r) => s + r.deflected, 0)}`);
    }
    console.log(`EMPRESS FAIRNESS\n${lines.join('\n')}`);
  });
});
