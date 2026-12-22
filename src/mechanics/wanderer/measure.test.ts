// THE RONIN's measured fights. A short check always runs; the tables run with RONIN_BENCH=1 (N fights a row).
import { describe, expect, it } from 'vitest';
import type { AbilityId } from '../../core/contract';
import { fight, summary, type FightOptions } from './bench';
import { WANDERER_ROW } from './index';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const N = Number(env.RONIN_N ?? 60);
const TWO: AbilityId[] = ['berserk', 'fire'];
const rows = (o: Omit<FightOptions, 'seed'>, n = N) => Array.from({ length: n }, (_, k) => fight({ ...o, seed: k + 1 }));
const restore = { ...WANDERER_ROW };

describe('measured fights', () => {
  it('the bench works: heavies come out, guards break, draws are seen and answered', () => {
    const r = rows({ scene: 'alone', hearts: 6, who: 'reader', ...{ hp: 70, slash: 1 } }, 3);
    Object.assign(WANDERER_ROW, restore);
    console.log(summary('check', r));
    expect(r.reduce((a, q) => a + q.heavies, 0)).toBeGreaterThan(0);
    expect(r.reduce((a, q) => a + q.breaks, 0)).toBeGreaterThan(0);
    expect(r.reduce((a, q) => a + q.draws, 0)).toBeGreaterThan(0);
  }, 60000);

  it.runIf(env.RONIN_BENCH === '1')('the tables', () => {
    const out: string[] = [];
    const t = Date.now();
    for (const hp of [70, 90]) for (const slash of [1, 2]) {
      const row = `hp ${hp} slash ${slash}`;
      for (const hearts of [6, 4]) out.push(summary(`${row} alone reader ${hearts} hearts`, rows({ scene: 'alone', hearts, who: 'reader', hp, slash })));
      out.push(summary(`${row} alone masher 6 hearts (30 s)`, rows({ scene: 'alone', hearts: 6, who: 'masher', hp, slash, seconds: 30 })));
      out.push(summary(`${row} reds reader 6 hearts`, rows({ scene: 'reds', hearts: 6, who: 'reader', hp, slash })));
      out.push(summary(`${row} reds reader 6 hearts, 2 down`, rows({ scene: 'reds', hearts: 6, down: 2, who: 'reader', hp, slash }, Math.max(N, Math.min(80, N * 2)))));
    }
    out.push(summary('hp 70 slash 1 alone reader 6 hearts, powers', rows({ scene: 'alone', hearts: 6, who: 'reader', hp: 70, slash: 1, powers: TWO })));
    out.push(summary('hp 70 slash 1 alone lights only 6 hearts', rows({ scene: 'alone', hearts: 6, who: 'lights', hp: 70, slash: 1 })));
    Object.assign(WANDERER_ROW, restore);
    console.log(`${out.join('\n')}\n${N} fights a row, ${((Date.now() - t) / 1000).toFixed(0)} s`);
  }, 3_600_000);
});
