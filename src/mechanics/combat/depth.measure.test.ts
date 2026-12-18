// Combat depth benchmark (plan §10.3). Opt-in: MEASURE=1 npx vitest run src/mechanics/combat/depth.measure.test.ts
// prints the tables; without MEASURE only a small smoke subset runs (the bench works, the bots behave).
import { describe, expect, it } from 'vitest';
import { createNinja } from '../enemies';
import { createPlayer } from '../player';
import type { PlayerOptions } from '../shared/player';
import { decentBot, diveLoopBot, fight, fromAbove, HEADER, slideLoopBot, sprintLoopBot, throwThenSword, withKnockdown, withOpener, hintFor, kiteBot, panicBot, row, runCohort, skilledBot, spamBot, type BotMaker, type FightOpts } from './bench';
import { DEPTH, DEPTH_OFF, type DepthConfig } from './depth';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const MEASURE = env.MEASURE === '1';
const player = (o: PlayerOptions) => createPlayer(o);
const base = { player, enemy: createNinja } satisfies Partial<FightOpts>;

const DEFAULTS = { ...DEPTH };
/** The four bots, told what a player would learn from the switches that are on. */
const bots = (): [string, BotMaker][] => [
  ['SPAM', spamBot],
  ['PANIC', panicBot],
  ['DECENT', decentBot(hintFor())],
  ['SKILLED', skilledBot(hintFor())],
];

function table(title: string, size: number, cfg: Partial<DepthConfig>, only?: [string, BotMaker][]): string {
  Object.assign(DEPTH, DEFAULTS, cfg);
  const lines = [`── ${title} · ${size === 1 ? 'lone ninja' : `${size}-squad`} · 15 layouts`, HEADER];
  for (const [name, bot] of only ?? bots()) lines.push(row(name, runCohort({ ...base, bot, size })));
  Object.assign(DEPTH, DEFAULTS);
  return lines.join('\n');
}
/** Extra variants from the environment: VARIANTS='name:key=v,key=v;name2:…' (numbers, true / false), on top of ALL ON. */
const extra: [string, Partial<DepthConfig>][] = (env.VARIANTS ?? '')
  .split(';')
  .filter((v) => v.trim())
  .map((v) => {
    const [name, kvs] = v.split(':');
    const o: Record<string, number | boolean> = { whiffCost: true, rhythm: true, riposte: true };
    for (const kv of (kvs ?? '').split(',').filter((x) => x)) {
      const [key, val] = kv.split('=');
      o[key] = val === 'true' ? true : val === 'false' ? false : Number(val);
    }
    return [name, o as Partial<DepthConfig>];
  });
const VARIANTS: [string, Partial<DepthConfig>][] = [
  ['BASELINE (all off)', DEPTH_OFF],
  ['A whiffs cost', { ...DEPTH_OFF, whiffCost: true }],
  ['B rhythm', { ...DEPTH_OFF, rhythm: true }],
  ['C riposte', { ...DEPTH_OFF, riposte: true }],
  ['F foot plant', { ...DEPTH_OFF, footPlant: true }],
  ['ALL ON (A+B+C+F)', { whiffCost: true, rhythm: true, riposte: true, footPlant: true }],
  ...extra,
];

describe('depth bench — smoke (always on)', () => {
  // the depth switches as shipped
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

describe.skipIf(!MEASURE)('depth bench — tables (MEASURE=1; env ONLY=<variant name prefix> to run one)', () => {
  it('variants: 4-squad, the four bots', () => {
    for (const [name, cfg] of VARIANTS) if (!env.ONLY || name.startsWith(env.ONLY)) console.log(table(name, 4, cfg));
    expect(true).toBe(true);
  }, 3_600_000);
  it('ALL ON: 3- and 6-squads and a lone ninja', () => {
    if (env.ONLY && !'ALL ON'.startsWith(env.ONLY)) return;
    for (const size of [3, 6, 1]) console.log(table('ALL ON (A+B+C+F)', size, { whiffCost: true, rhythm: true, riposte: true, footPlant: true }));
    expect(true).toBe(true);
  }, 3_600_000);
  it('DROP (review D5): ground / from a 4 m / 8 m perch for SPAM and SKILLED, and the dive-loop bots (ALL ON)', () => {
    if (env.ONLY && !'DROP'.startsWith(env.ONLY)) return;
    Object.assign(DEPTH, DEFAULTS, { whiffCost: true, rhythm: true, riposte: true, footPlant: true });
    const lines = ['── DROP · 4-squad · 15 layouts (ALL ON)', HEADER];
    for (const [name, bot, pillar] of [
      ['SKILLED ground', skilledBot(hintFor()), undefined],
      ['SKILLED from 4 m', fromAbove(skilledBot(hintFor())), 4],
      ['SKILLED from 8 m', fromAbove(skilledBot(hintFor())), 8],
      ['SPAM ground', spamBot, undefined],
      ['SPAM from 4 m', fromAbove(spamBot), 4],
      ['SPAM from 8 m', fromAbove(spamBot), 8],
      ['DIVE LOOP single jump', diveLoopBot(false), undefined],
      ['DIVE LOOP double jump', diveLoopBot(true), undefined],
    ] as [string, BotMaker, number | undefined][])
      lines.push(row(name, runCohort({ ...base, bot, size: 4, pillar })));
    Object.assign(DEPTH, DEFAULTS);
    console.log(lines.join('\n'));
    expect(true).toBe(true);
  }, 1_800_000);
  it('THROW (C4): KITE with the auto-target off / on, SKILLED and SKILLED throw-then-sword (ALL ON)', () => {
    if (env.ONLY && !'THROW'.startsWith(env.ONLY)) return;
    const lines = ['── THROW · 4-squad · 15 layouts (ALL ON; ammo 5, regen as tuned)', HEADER];
    for (const [name, bot, auto] of [
      ['KITE (auto off)', kiteBot, false],
      ['KITE (auto on)', kiteBot, true],
      ['SKILLED', skilledBot(hintFor()), true],
      ['SKILLED throw → sword', throwThenSword(skilledBot(hintFor())), true],
    ] as [string, BotMaker, boolean][]) {
      Object.assign(DEPTH, DEFAULTS, { whiffCost: true, rhythm: true, riposte: true, footPlant: true, throwAuto: auto });
      lines.push(row(name, runCohort({ ...base, bot, size: 4 })));
    }
    Object.assign(DEPTH, DEFAULTS);
    console.log(lines.join('\n'));
    expect(true).toBe(true);
  }, 1_800_000);
  it('SPECIAL (C3): sprint-attack / slide-cut loops and SKILLED openers — main blades and a KNOCKDOWN stand-in (ALL ON)', () => {
    if (env.ONLY && !'SPECIAL'.startsWith(env.ONLY)) return;
    Object.assign(DEPTH, DEFAULTS, { whiffCost: true, rhythm: true, riposte: true, footPlant: true });
    const kd = withKnockdown(createNinja);
    const lines = ['── SPECIAL · 4-squad · 15 layouts (ALL ON) · "KD" = blades wrapped in the bench KNOCKDOWN stand-in', HEADER];
    for (const [name, bot, enemy] of [
      ['SPRINT LOOP', sprintLoopBot, createNinja],
      ['SLIDE LOOP', slideLoopBot, createNinja],
      ['SLIDE LOOP KD', slideLoopBot, kd],
      ['SKILLED', skilledBot(hintFor()), createNinja],
      ['SKILLED sprint opener', withOpener('sprint', skilledBot(hintFor())), createNinja],
      ['SKILLED slide opener KD', withOpener('slide', skilledBot(hintFor())), kd],
    ] as [string, BotMaker, FightOpts['enemy']][])
      lines.push(row(name, runCohort({ ...base, enemy, bot, size: 4 })));
    Object.assign(DEPTH, DEFAULTS);
    console.log(lines.join('\n'));
    expect(true).toBe(true);
  }, 1_800_000);
  it('kiting (back away + throw), baseline', () => {
    if (env.ONLY && !'KITE'.startsWith(env.ONLY)) return;
    console.log(table('BASELINE kite', 4, DEPTH_OFF, [['KITE', kiteBot]]));
    expect(true).toBe(true);
  }, 900_000);
});
