// THE RONIN's measured fights. A short check always runs; the tables run with RONIN_BENCH=1 (N fights a row).
import { describe, expect, it } from 'vitest';
import type { AbilityId } from '../../core/contract';
import { fight, summary, type FightOptions } from './bench';
import { WANDERER_ROW, WANDERER_TRY } from './index';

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
    for (const hp of [70, 90, 110]) for (const slash of [1, 2]) {
      const row = `hp ${hp} slash ${slash}`;
      const add = (name: string, o: Omit<FightOptions, 'seed' | 'hp' | 'slash'>, n = N) => out.push(summary(`${row} ${name}`, rows({ ...o, hp, slash }, n)));
      add('alone reader 6 hearts', { scene: 'alone', hearts: 6, who: 'reader' });
      add('alone reader 4 hearts', { scene: 'alone', hearts: 4, who: 'reader' });
      add('alone reader 6 hearts, powers', { scene: 'alone', hearts: 6, who: 'reader', powers: TWO });
      add('alone lights only 6 hearts', { scene: 'alone', hearts: 6, who: 'lights' });
      add('alone masher 6 hearts (30 s)', { scene: 'alone', hearts: 6, who: 'masher', seconds: 30 });
      add('alone heavies only 6 hearts (30 s)', { scene: 'alone', hearts: 6, who: 'heavies', seconds: 30 });
      add('reds reader 6 hearts', { scene: 'reds', hearts: 6, who: 'reader' });
      add('reds reader 6 hearts, 2 down', { scene: 'reds', hearts: 6, down: 2, who: 'reader' }, Math.max(N, Math.min(80, N * 2)));
    }
    Object.assign(WANDERER_ROW, restore);
    console.log(`${out.join('\n')}\n${N} fights a row, ${((Date.now() - t) / 1000).toFixed(0)} s`);
  }, 3_600_000);

  it.runIf(env.RONIN_SWEEP === '1')('the sweep', () => {
    const out: string[] = [];
    const was = { ...WANDERER_TRY };
    const n = Number(env.RONIN_N ?? 60);
    type Extra = Omit<FightOptions, 'seed' | 'slash' | 'hp' | 'scene' | 'hearts'>;
    const add = (name: string, hp: number, o: Extra, k = n, scene: FightOptions['scene'] = 'alone') => out.push(summary(name, rows({ hearts: 6, slash: 1, hp, scene, ...o }, k)));
    add('(baseline) two reds without him, 2 down', 110, { who: 'reader', down: 2 }, 4 * n, 'reds only');
    add('(baseline) two reds without him, 6 hearts', 110, { who: 'reader' }, 4 * n, 'reds only');
    for (const hp of [90, 100, 110]) {
      const row = `hp ${hp}`;
      add(`${row} reader`, hp, { who: 'reader' });
      add(`${row} reader, 4 hearts`, hp, { who: 'reader', down: 2 });
      add(`${row} heavies`, hp, { who: 'heavies' });
      add(`${row} lights, dodging`, hp, { who: 'lights' });
      add(`${row} masher`, hp, { who: 'masher', seconds: 30 });
      add(`${row} runs away for 7 s`, hp, { who: 'runner', seconds: 7 });
      add(`${row} reds, 2 down`, hp, { who: 'reader', down: 2 }, 4 * n, 'reds');
      add(`${row} reds, 6 hearts`, hp, { who: 'reader' }, 4 * n, 'reds');
    }
    Object.assign(WANDERER_TRY, was);
    Object.assign(WANDERER_ROW, restore);
    console.log(out.join('\n'));
  }, 3_600_000);
});
