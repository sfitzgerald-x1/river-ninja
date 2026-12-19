// SLOT CANYON WITH PHASE (lead request, leg 4). MEASURE=1 prints the tables (PH_W selects widths); always on: a step chain
// (no kicks) and the motor's refusal of a step during a wall run.
import { describe, expect, it } from 'vitest';
import { bestPhase, bridgePhaseScripts, chainPhaseScripts, comfortPhase, jumpPhaseScripts, phaseRun, stepChainScripts, type PhaseScript } from './slotPhase';

const env = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const MEASURE = !!env.MEASURE;
const WIDTHS = env.PH_W ? env.PH_W.split(',').map(Number) : [2.6, 3.2, 4.0];
const strip = (s: PhaseScript) => ({ e: s.entry, d: s.d, k: s.kicks.length, sr: s.stepRuns, at: s.stepAt, a: Math.round((s.across * 180) / Math.PI), dj: s.dj, dash: s.dash, st: s.steps });

describe.skipIf(!MEASURE)('SLOT WITH PHASE: the measurement (MEASURE=1)', () => {
  for (const w of WIDTHS)
    it(`width ${w} m`, { timeout: 7_200_000 }, () => {
      const t0 = Date.now();
      const row: Record<string, unknown> = { w };
      const j = bestPhase(w, 0, jumpPhaseScripts());
      row.jumpPhase = { max: j.max, best: strip(j.best), scripts: j.screened };
      const b = bestPhase(w, 0, bridgePhaseScripts());
      row.bridgePhase = { max: b.max, best: strip(b.best), scripts: b.screened };
      for (const entry of ['sprint', 'jump'] as const) {
        const k3 = bestPhase(w, 0, chainPhaseScripts(3, entry, false), 1);
        row[`kick3.${entry}`] = { max: k3.max, comfortable: comfortPhase(w, 0, k3.best, k3.max), maxY: k3.maxY };
        const k3p = bestPhase(w, 0, chainPhaseScripts(3, entry, true));
        row[`kick3+kit+phase.${entry}`] = { max: k3p.max, comfortable: comfortPhase(w, 0, k3p.best, k3p.max), best: strip(k3p.best) };
        for (const n of [2, 3]) {
          const sc = bestPhase(w, 0, stepChainScripts(n, entry));
          row[`stepChain${n}.${entry}`] = { max: sc.max, comfortable: sc.max > 0 ? comfortPhase(w, 0, sc.best, sc.max) : 0, best: strip(sc.best), runs: sc.runs, maxY: sc.maxY };
        }
      }
      row.seconds = Math.round((Date.now() - t0) / 1000);
      console.info(`PH ${JSON.stringify(row)}`);
    });
});

describe('SLOT WITH PHASE (always on)', () => {
  it('a 3.2 m slot: two exchanges made by Phase steps across (no kicks) — three runs, low (a step adds no height)', () => {
    const r = phaseRun(3.2, Infinity, 0, { entry: 'sprint', kicks: [], stepRuns: 2, stepAt: 1, across: Math.PI / 6, dj: null, dash: null, steps: [] }, true);
    expect(r.runs).toBe(3);
    expect(r.extraRun).toBe(false);
    expect(r.maxY).toBeLessThan(1.5);
  });
});
