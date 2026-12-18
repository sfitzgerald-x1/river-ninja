// Combat depth benchmark (plan §10.3). Opt-in: MEASURE=1 npx vitest run src/mechanics/combat/depth.measure.test.ts
// prints the tables; without MEASURE only a small smoke subset runs (the bench works, the bots behave).
import { describe, expect, it } from 'vitest';
import { createNinja } from '../enemies';
import { createPlayer } from '../player';
import type { PlayerOptions } from '../shared/player';
import { decentBot, fight, HEADER, kiteBot, panicBot, row, runCohort, skilledBot, spamBot, type BotMaker, type FightOpts } from './bench';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const MEASURE = env.MEASURE === '1';
const player = (o: PlayerOptions) => createPlayer(o);
const base = { player, enemy: createNinja } satisfies Partial<FightOpts>;

const BOTS: [string, BotMaker][] = [
  ['SPAM', spamBot],
  ['PANIC', panicBot],
  ['DECENT', decentBot()],
  ['SKILLED', skilledBot()],
];

function table(title: string, size: number, bots: [string, BotMaker][] = BOTS): string {
  const lines = [`── ${title} · ${size === 1 ? 'lone ninja' : `${size}-squad`} · 15 layouts`, HEADER];
  for (const [name, bot] of bots) lines.push(row(name, runCohort({ ...base, bot, size })));
  return lines.join('\n');
}

describe('depth bench — smoke (always on)', () => {
  it('a lone ninja: SKILLED wins quickly; SPAM fights to an end; the bench reports consistent numbers', () => {
    const s = fight({ ...base, bot: skilledBot(), size: 1, radius: 4 });
    expect(s.won).toBe(true);
    expect(s.clear).toBeGreaterThan(0);
    expect(s.clear).toBeLessThan(10);
    const m = fight({ ...base, bot: spamBot, size: 1, radius: 4 });
    expect(m.won || m.died).toBe(true);
    expect(m.playerSwipes).toBeGreaterThan(0);
    expect(m.whiffs).toBeLessThanOrEqual(m.playerSwipes);
  }, 60_000);
});

describe.skipIf(!MEASURE)('depth bench — tables (MEASURE=1)', () => {
  it('BASELINE: 4-squad, the four bots', () => {
    console.log(table('BASELINE', 4));
    expect(true).toBe(true);
  }, 900_000);
  it('BASELINE: 3- and 6-squads and a lone ninja', () => {
    for (const size of [3, 6, 1]) console.log(table('BASELINE', size));
    expect(true).toBe(true);
  }, 900_000);
  it('BASELINE: kiting (back away + throw)', () => {
    console.log(table('BASELINE kite', 4, [['KITE', kiteBot]]));
    expect(true).toBe(true);
  }, 900_000);
});
