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
  const avg = (f: (r: FightResult) => number) => (rs.reduce((s, r) => s + f(r), 0) / rs.length).toFixed(1);
  const sum = (f: (r: FightResult) => number) => rs.reduce((s, r) => s + f(r), 0);
  return (
    `won ${won.length}/${rs.length} (${((100 * won.length) / rs.length).toFixed(0)} %) · median win ${isNaN(med) ? '—' : med.toFixed(0)} s` +
    ` [${ts.length ? `${ts[0].toFixed(0)}–${ts[ts.length - 1].toFixed(0)}` : '—'}] · wins losing ≤ 2 pips ${won.filter((r) => r.pipsLost <= 2).length}/${won.length}` +
    ` · her distance ${avg((r) => r.meanDist)} m, dashes ${avg((r) => r.dashesPerMin)} / min, hops ${avg((r) => r.hopsPerMin)} / min` +
    ` · casts ${sum((r) => r.casts)}, broken ${sum((r) => r.breaks)}, landings punished ${sum((r) => r.punished)}` +
    ` · guard tells in her fire ${sum((r) => r.heavyTellsInFire)} · closest gap between attackers ${Math.min(...rs.map((r) => r.closestGap)).toFixed(3)} s` +
    ` · pips by ${JSON.stringify(agg)} · guards killed ${sum((r) => r.heaviesKilled)}`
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

describe.skipIf(!MEASURE)('fairness cohorts (MEASURE=1): 20 seeded fights each, the shared numbers', () => {
  it('spam / decent / skilled × with her two guards (the real fight) and alone', () => {
    const lines: string[] = [];
    for (const heavies of [true, false])
      for (const k of ['spam', 'decent', 'skilled'] as BotKind[]) {
        const rs = Array.from({ length: 20 }, (_, s) => fight(k, s, { heavies, maxTime: 180 }));
        lines.push(`${heavies ? 'with guards' : 'alone      '} ${k.padEnd(8)} ${summary(rs)}`);
      }
    console.log(`EMPRESS FAIRNESS\n${lines.join('\n')}`);
  });
});

describe.skipIf(!MEASURE)('the honest bench (MEASURE=1): both guards, 20 seeds (the gating decent rows 40), without / with the production Berserk', () => {
  it('spam / decent / skilled: wins, median win, pips lost, casts started / completed / broken', () => {
    const lines: string[] = [];
    for (const berserk of [false, true])
      for (const k of ['spam', 'decent', 'skilled'] as BotKind[]) {
        if (berserk && k === 'spam') continue; // the spam bot presses nothing but the sword
        const rs: (FightResult & { rises: number })[] = [];
        const N = k === 'decent' ? 40 : 20;
        for (let s = 0; s < N; s++) {
          let rises = 0;
          let last = '';
          const r = fight(k, s, {
            heavies: true,
            maxTime: 180,
            berserk,
            onStep: (w) => {
              const a = w.empress.debug().act;
              if (a === 'rise' && last !== 'rise') rises++;
              last = a;
            },
          });
          rs.push({ ...r, rises });
        }
        const won = rs.filter((r) => r.won);
        const ts = won.map((r) => r.t).sort((a, b) => a - b);
        const sum = (f: (r: FightResult & { rises: number }) => number) => rs.reduce((x, r) => x + f(r), 0);
        lines.push(
          `${berserk ? '+Berserk' : 'base   '} ${k.padEnd(8)} won ${won.length}/${rs.length} · median win ${ts.length ? ts[Math.floor(ts.length / 2)].toFixed(0) : '—'} s · pips lost ${(sum((r) => r.pipsLost) / rs.length).toFixed(1)} a fight (wins ≤ 2 pips ${won.filter((r) => r.pipsLost <= 2).length}/${won.length}) · casts started ${sum((r) => r.rises)} / completed ${sum((r) => r.casts)} / broken ${sum((r) => r.breaks)} · berserks ${sum((r) => r.berserks)}, hits deflected ${sum((r) => r.deflected)} · pips by ${JSON.stringify(rs.reduce((a: Record<string, number>, r) => { for (const [x, v] of Object.entries(r.pipsBy)) a[x] = (a[x] ?? 0) + v; return a; }, {}))}`,
        );
      }
    console.log(`EMPRESS HONEST BENCH\n${lines.join('\n')}`);
  });
});
