// THE RONIN's measured fights. A short check always runs; the tables run with RONIN_BENCH=1 (N fights a row).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AbilityId } from '../../core/contract';
import { box3 } from '../../core/math';
import { BERSERK_RESPECT } from '../shared/berserkRespect';
import { fight, type FightRow, summary, type FightOptions, fury, furySummary, setWord, WORD } from './bench';
import { WANDERER, WANDERER_ROW } from './index';

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const N = Number(env.RONIN_N ?? 60);
const TWO: AbilityId[] = ['berserk', 'fire'];
const rows = (o: Omit<FightOptions, 'seed'>, n = N) => Array.from({ length: n }, (_, k) => fight({ ...o, seed: k + 1 }));
const restore = { ...WANDERER_ROW };

describe('measured fights', () => {
  it('the bench works: heavies come out, guards break, draws are seen and answered', () => {
    const r = rows({ scene: 'alone', hearts: 6, who: 'reader', hp: restore.hp, slash: 1 }, 3);
    Object.assign(WANDERER_ROW, restore);
    console.log(summary('check', r));
    expect(r.reduce((a, q) => a + q.heavies, 0)).toBeGreaterThan(0);
    expect(r.reduce((a, q) => a + q.breaks, 0)).toBeGreaterThan(0);
    expect(r.reduce((a, q) => a + q.draws, 0)).toBeGreaterThan(0);
  }, 60000);

  // THE LEAD'S BAR (2026-12-22): mashing must not be the better way to fight him than reading him
  it('no way of fighting him is both quicker and cheaper in hearts than reading him; none takes 60 s; a masher never kills him, nor dies', () => {
    const n = 20;
    const mid = (x: number[]) => [...x].sort((a, b) => a - b)[Math.floor(x.length / 2)];
    const of = (who: FightOptions['who'], more: Partial<FightOptions> = {}) => rows({ scene: 'alone', hearts: 6, who, hp: restore.hp, slash: restore.drawDamage, ...more }, n);
    const reader = of('reader');
    const best = { time: mid(reader.map((r) => r.time)), lost: mid(reader.map((r) => r.lost)) };
    expect(reader.every((r) => r.won)).toBe(true);
    const said = [`reader ${best.time.toFixed(1)} s, ${best.lost}`];
    for (const who of ['heavies', 'lights'] as const) {
      const q = of(who, { hearts: 99 });
      const it = { time: mid(q.map((r) => r.time)), lost: mid(q.map((r) => r.lost)) };
      said.push(`${who} ${it.time.toFixed(1)} s, ${it.lost}, slowest ${Math.max(...q.map((r) => r.time)).toFixed(0)} s`);
      expect.soft(it.time < best.time && it.lost <= best.lost, `${who}: quicker and no dearer`).toBe(false);
      expect.soft(q.every((r) => r.won && r.time < 60), who).toBe(true);
    }
    const masher = of('masher', { seconds: 30 });
    said.push(`masher loses ${mid(masher.map((r) => r.lost))}`);
    Object.assign(WANDERER_ROW, restore);
    console.log(said.join(' · '));
    expect(masher.some((r) => r.won || r.died)).toBe(false);
    expect(mid(masher.map((r) => r.lost))).toBeGreaterThanOrEqual(2);
  }, 120_000);

  // THE LEAD'S ROW FOR PHASE (2026-12-22), fixed before the numbers: 20 paired seeds, medians. Quicker for the same hearts is
  // allowed (a power won from a boss may help); BOTH quicker AND cheaper is not
  it('no Phase route is both quicker and cheaper in hearts than reading him', () => {
    const mid = (x: number[]) => [...x].sort((a, b) => a - b)[Math.floor(x.length / 2)];
    const of = (more: Partial<FightOptions>) => rows({ scene: 'alone', hearts: 6, who: 'phase', hp: restore.hp, slash: restore.drawDamage, powers: ['phase'], ...more }, 20);
    const both = (q: ReturnType<typeof of>) => ({ time: mid(q.map((r) => r.time)), lost: mid(q.map((r) => r.lost)), won: q.filter((r) => r.won).length });
    const read = both(of({ who: 'reader', powers: [] }));
    const routes: [string, Partial<FightOptions>][] = [
      ['heavy from the front, then read', { phase: { verb: 'heavy', from: 'front' } }],
      ['light from the front, then read', { phase: { verb: 'attack', from: 'front' } }],
      ['Fire from the front, then read', { phase: { verb: 'ability2', from: 'front' }, powers: ['phase', 'fire'] }],
      ['cut from behind', { phase: { verb: 'heavy', from: 'behind' } }],
      ['light from behind', { phase: { verb: 'attack', from: 'behind' } }],
      ['cut from behind, then Fire', { phase: { verb: 'heavy', from: 'behind', thenFire: true }, powers: ['phase', 'fire'] }],
      ['heavy from the front, then Fire', { phase: { verb: 'heavy', from: 'front', thenFire: true }, powers: ['phase', 'fire'] }],
      ['wait behind him', { who: 'phaseWait' }],
    ];
    const U = WANDERER.unseen as unknown as { rung: 1 | 2 };
    const live = U.rung;
    const said = [`reads him ${read.time.toFixed(1)} s, ${read.lost} (every Phase route vanishes again whenever it is ready)`];
    try {
      for (const rung of [1, 2] as const) {
        U.rung = rung;
        for (const [name, more] of routes) {
          const q = both(of(more));
          const beats = q.time < read.time && q.lost < read.lost;
          said.push(`rung ${rung}${rung === live ? ' (live)' : ''} ${name}: ${q.time.toFixed(1)} s, ${q.lost}, won ${q.won}/20${beats ? '  <-- BOTH' : ''}`);
          if (rung === live) expect.soft(beats, name).toBe(false);
        }
      }
    } finally {
      U.rung = live;
      Object.assign(WANDERER_ROW, restore);
    }
    console.log(said.join('\n'));
  }, 180_000);

  // WHERE HE STANDS (the autumn wood, leg 3): 6 hearts, Berserk and Fire, no Phase. Reported, not asserted, until the lead has ruled
  it.runIf(env.RONIN_POWERS === '1')('the keeper of the autumn gate: Berserk and Fire', () => {
    const mid = (x: number[]) => [...x].sort((a, b) => a - b)[Math.floor(x.length / 2)];
    const G = WANDERER.guard as unknown as { stopsFire: boolean };
    const live = G.stopsFire;
    const out: string[] = [];
    type More = Partial<FightOptions>;
    const run = (more: More, n = 20) => rows({ scene: 'alone', hearts: 6, who: 'reader', hp: restore.hp, slash: restore.drawDamage, powers: TWO, seconds: 90, ...more }, n);
    const say = (name: string, q: ReturnType<typeof run>, ref?: { time: number; lost: number }) => {
      const time = mid(q.map((r) => r.time));
      const lost = mid(q.map((r) => r.lost));
      const beats = ref && q.filter((r) => r.won).length > q.length / 2 && time < ref.time && lost < ref.lost;
      const sorted = q.filter((r) => r.won).map((r) => r.time).sort((a, b) => a - b);
      out.push(`${name.padEnd(58)} ${time.toFixed(1)} s (won in ${sorted.length ? `${sorted[0].toFixed(0)}-${sorted[sorted.length - 1].toFixed(0)}` : '-'}), lost ${lost} (worst ${Math.max(...q.map((r) => r.lost))}), won ${q.filter((r) => r.won).length}, died ${q.filter((r) => r.died).length} of ${q.length} · breaks ${(q.reduce((a, r) => a + r.breaks, 0) / q.length).toFixed(1)} · Fire ${(q.reduce((a, r) => a + r.fires, 0) / q.length).toFixed(1)} thrown, ${(q.reduce((a, r) => a + r.fireHurt, 0) / q.length).toFixed(0)} health${beats ? '   <-- BOTH quicker and cheaper' : ''}`);
      return { time, lost };
    };
    const none = say('reads him, no powers', run({ powers: [] }));
    say('reads him, owns both, uses neither', run({}));
    const ref = say('READS HIM, uses both in his openings (the reference)', run({ berserk: 'opening', fire: 'opening' }));
    say('reads him, Berserk in his openings', run({ berserk: 'opening' }), none);
    say('reads him, Berserk at once', run({ berserk: 'ready' }), ref);
    say('heavies only, no powers', run({ who: 'heavies', powers: [] }), none);
    say('heavies only, Berserk at once', run({ who: 'heavies', berserk: 'ready' }), ref);
    say('mashes light, Berserk at once', run({ who: 'masher', berserk: 'ready' }), ref);
    say('never dodges (light, heavy at his guard), no powers', run({ who: 'never', powers: [] }), none);
    say('never dodges, Berserk and Fire whenever ready', run({ who: 'never', berserk: 'ready', fire: 'ready' }), ref);
    try {
      for (const stops of [true, false]) {
        G.stopsFire = stops;
        const how = stops ? 'guard stops Fire' : 'Fire breaks guard';
        say(`${how}: reads him, Fire at his braced front`, run({ fire: 'braced' }), ref);
        say(`${how}: reads him, Fire in his openings`, run({ fire: 'opening' }), ref);
        say(`${how}: Fire from range, backing away, nothing else`, run({ who: 'never', fire: 'range' }), ref);
        say(`${how}: taps Fire from range and whenever ready, then closes`, run({ fire: 'ready' }), ref);
      }
    } finally {
      G.stopsFire = live;
    }
    say('KEEPER 60 fights, 6 hearts: owns both, uses neither', run({}, 60));
    say('KEEPER 60 fights, 6 hearts: uses both in his openings', run({ berserk: 'opening', fire: 'opening' }, 60));
    say('KEEPER 60 fights, 4 hearts left: owns both, uses neither', run({ down: 2 }, 60));
    say('KEEPER 60 fights, 4 hearts left: uses both in his openings', run({ down: 2, berserk: 'opening', fire: 'opening' }, 60));
    Object.assign(WANDERER_ROW, restore);
    console.log(out.join('\n'));
  }, 600_000);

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

  it.runIf(env.RONIN_SWEEP === '1')('the final set', () => {
    const out: string[] = [];
    const n = N;
    type Extra = Omit<FightOptions, 'seed' | 'slash' | 'hp' | 'scene' | 'hearts'> & { hearts?: number; hp?: number };
    const add = (name: string, o: Extra, k = n, scene: FightOptions['scene'] = 'alone') => out.push(summary(name, rows({ hearts: 6, slash: 1, hp: restore.hp, scene, ...o }, k)));
    add('reader', { who: 'reader' });
    add('reader, 4 hearts', { who: 'reader', down: 2 });
    add('heavies', { who: 'heavies' });
    add('heavies, never dodging, any hearts', { who: 'heavies', hearts: 99 });
    add('lights, dodging', { who: 'lights' });
    add('masher', { who: 'masher', seconds: 30 });
    add('phase, behind him, cut', { who: 'phase', powers: ['phase'] });
    add('phase, wait behind him', { who: 'phaseWait', powers: ['phase'] });
    const S = WANDERER as unknown as { searchTime: number };
    const search = S.searchTime;
    S.searchTime = 5;
    add('(info) searches 5 s: phase, wait behind him', { who: 'phaseWait', powers: ['phase'] });
    S.searchTime = search;
    add('runs away for 7 s', { who: 'runner', seconds: 7 });
    add('runs from him and two reds for 7 s', { who: 'runner', seconds: 7 }, n, 'reds');
    add('runs from two reds alone for 7 s', { who: 'runner', seconds: 7 }, n, 'reds only');
    add('two reds without him, 2 down', { who: 'reader', down: 2 }, 4 * n, 'reds only');
    add('reds, 2 down', { who: 'reader', down: 2 }, 4 * n, 'reds');
    add('reds, 6 hearts', { who: 'reader' }, 4 * n, 'reds');
    Object.assign(WANDERER_ROW, restore);
    console.log(out.join('\n'));
  }, 3_600_000);
});

/** BERSERK, THE SHARED RULE (shared/berserkRespect.ts). The count: RONIN_BERSERK_COUNT=1, 20 fights a row, seeds 1 to 20. */
describe('one Berserk and his half (the shared rule)', () => {
  const mid = (x: number[]) => [...x].sort((a, b) => a - b)[Math.floor(x.length / 2)];
  const run = (n: number, more: Partial<FightOptions>) => {
    try {
      return rows({ scene: 'alone', hearts: 6, who: 'reader', hp: restore.hp, slash: restore.drawDamage, powers: ['berserk'], berserk: 'ready', ...more }, n);
    } finally {
      Object.assign(WANDERER_ROW, restore);
    }
  };
  /** the FIRST Berserk of each fight that had one (it is pressed as he comes within 5 m: he is whole then, and the row says how often) */
  const read = (r: FightRow[]) => {
    const first = r.flatMap((x) => x.rages.slice(0, 1));
    const costs = first.map((x) => x.cost);
    return {
      n: r.length,
      berserks: first.length,
      full: first.filter((x) => x.full).length,
      kills: first.filter((x) => x.full && x.killed).length,
      cost: costs.length ? mid(costs) : NaN,
      costs,
      won: r.filter((x) => x.won).length,
      died: r.filter((x) => x.died).length,
      lost: mid(r.map((x) => x.lost)),
      time: mid(r.map((x) => x.time)),
      unseen: Math.max(...r.map((x) => x.unseen)),
      off: r.reduce((a, x) => a + x.offGround, 0),
      early: r.reduce((a, x) => a + x.early, 0),
    };
  };
  const pc = (x: number) => (100 * x).toFixed(0);
  const say = (name: string, q: ReturnType<typeof read>) =>
    `${name.padEnd(52)} killed from full health by one Berserk ${q.kills} of ${q.n} (it found him whole in ${q.full} of ${q.berserks}) · it cost him ${pc(q.cost)} % at the median (${q.costs.length ? `${pc(Math.min(...q.costs))}-${pc(Math.max(...q.costs))}` : '-'}) · won ${q.won}, died ${q.died} · hearts lost ${q.lost} · ${q.time.toFixed(1)} s · unseen ${q.unseen.toFixed(2)} s at most · off his ground ${q.off} steps · began too early ${q.early}`;

  it('the bench sees it: a Berserk runs, he begins nothing in it nor for 0.5 s after, and stays on his ground', () => {
    const q = read(run(2, { word: true, seconds: 20 }));
    console.log(say('check', q));
    expect(q.berserks).toBe(2);
    expect(q.early).toBe(0);
    expect(q.off).toBe(0);
  }, 60_000);

  it.runIf(env.RONIN_BERSERK_COUNT === '1')('THE COUNT: him alone, the decent player with Berserk and sword, before and after', () => {
    const n = 20;
    // (his clearing's own trunks as the edge of his ground, as a level would draw it)
    const drawn = [box3(-6, -1, -8.2, 6, 4, 8.2)];
    const before = read(run(n, { word: false }));
    const after = read(run(n, { word: true }));
    const without = read(run(n, { word: true, berserk: undefined }));
    console.log([
      say('BEFORE  decent, heavy at his guard', before),
      say('AFTER   decent, heavy at his guard   <- the bars', after),
      say('AFTER   the same player, Berserk never pressed', without),
      `hearts lost at the median: ${after.lost} with Berserk, ${without.lost} without`,
      say('(info) before, light swings only', read(run(n, { word: false, who: 'lights' }))),
      say('(info) after, light swings only', read(run(n, { word: true, who: 'lights' }))),
      say('(info) before, his ground drawn round the clearing', read(run(n, { word: false, ground: drawn }))),
      say('(info) after, his ground drawn round the clearing', read(run(n, { word: true, ground: drawn }))),
    ].join('\n'));
    expect.soft(after.berserks, 'fights with a Berserk').toBe(n);
    expect.soft(after.full, 'it found him whole').toBe(n);
    expect.soft(after.kills, 'killed from full health by one Berserk').toBe(0);
    expect.soft(after.cost, 'bar 6: cost at the median no more than without the rule').toBeLessThanOrEqual(before.cost + 1e-6);
    expect.soft(after.cost, 'cost at the median').toBeLessThanOrEqual(0.65);
    expect.soft(after.won, 'the decent player wins').toBeGreaterThanOrEqual(16);
    expect.soft(after.unseen, 's out of the picture').toBeLessThanOrEqual(BERSERK_RESPECT.unseen + 1e-6);
    expect.soft(after.off, 'steps off his ground').toBe(0);
    expect.soft(after.early, 'attacks in Berserk or within 0.5 s after').toBe(0);
  }, 3_600_000);
});

/** One Berserk (the lead's cap): RONIN_FURY=<fights a row>. THE RULE BEFORE the shared one (W.fury): only without his word on the list. */
describe.runIf(!!env.RONIN_FURY)('the player is berserk', () => {
  beforeEach(() => setWord(false));
  afterEach(() => setWord(WORD));
  it('one Berserk costs him at most 40 health, 25 at the median', () => {
    const n = Number(env.RONIN_FURY);
    const over: string[] = [];
    for (const g of ['open', 'clearing', 'wall', 'corner', 'opening'] as const)
      for (const s of ['lights', 'heavies', 'mix', 'spin', 'sprint', 'drop', 'fire', 'all'] as const) {
        const rows = Array.from({ length: n }, (_, k) => fury(k + 1, s, g));
        console.log(furySummary(`${g} ${s}`, rows));
        const hurt = rows.map((r) => r.hurt).sort((a, b) => a - b);
        if (hurt[n - 1] > 40 || hurt[Math.floor(n / 2)] > 25) over.push(`${g} ${s}: ${hurt[Math.floor(n / 2)]} / ${hurt[n - 1]}`);
      }
    expect(over).toEqual([]);
  }, 3_600_000);
});

/** A player who runs away (the lead's rows): RONIN_RUN=<fights a row>. */
describe.runIf(!!env.RONIN_RUN)('a player who runs away', () => {
  it('running does not pay: not both quicker and cheaper than reading him, with no powers and with both', () => {
    const n = Number(env.RONIN_RUN);
    const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
    const row = (name: string, o: Partial<FightOptions>) => {
      const r = rows({ scene: 'alone', hearts: 6, who: 'reader', hp: 110, slash: 1, ...o }, n);
      const won = r.filter((x) => x.won).map((x) => x.time);
      console.log(`RUN ${name.padEnd(46)} won ${won.length} (${won.length ? med(won).toFixed(1) : '-'} s) died ${r.filter((x) => x.died).length} of ${n} · lost ${med(r.map((x) => x.lost))} (mean ${(r.reduce((a, x) => a + x.lost, 0) / n).toFixed(1)}, worst ${Math.max(...r.map((x) => x.lost))}) · by draw ${(r.reduce((a, x) => a + x.drawHits, 0) / n).toFixed(1)} shuriken ${(r.reduce((a, x) => a + x.thrownHits, 0) / n).toFixed(1)}`);
      return { time: won.length ? med(won) : Infinity, lost: med(r.map((x) => x.lost)) };
    };
    row('keeps running, 7 s', { who: 'runner', seconds: 7 });
    row('keeps sprinting, 5 s', { who: 'sprinter', seconds: 5 });
    for (const powers of [[], TWO] as AbilityId[][]) {
      const use = powers.length ? { powers, berserk: 'opening' as const, fire: 'opening' as const } : {};
      const t = powers.length ? 'both powers' : 'no powers';
      const ref = row(`reads him, ${t}`, use);
      const run = row(`runs, turns, punishes his arrival, ${t}`, { ...use, who: 'turner' });
      expect(run.time < ref.time && run.lost < ref.lost, t).toBe(false);
    }
  }, 3_600_000);
});

/** The sakura maze: 4 hearts, 3 shurikens, no power. RONIN_SAKURA=<fights a row>. */
describe.runIf(!!env.RONIN_SAKURA)('the keeper of the sakura gate', () => {
  it('4 hearts, 3 shurikens, no power: a reader never dies, one who only cuts and dodges at most 3 times in 60', () => {
    const n = Number(env.RONIN_SAKURA);
    const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
    const mean = (xs: number[]) => (xs.reduce((a, x) => a + x, 0) / xs.length).toFixed(1);
    const died: Partial<Record<FightOptions['who'], number>> = {};
    for (const who of ['reader', 'lights', 'heavies', 'never', 'masher'] as const) {
      const r = rows({ scene: 'alone', hearts: 4, shurikens: 3, who, hp: 110, slash: 1, seconds: who === 'masher' ? 30 : 90 }, n);
      const won = r.filter((x) => x.won).map((x) => x.time);
      const lost = r.map((x) => x.lost);
      const left = r.map((x) => x.left);
      died[who] = r.filter((x) => x.died).length;
      console.log(`SAKURA ${who.padEnd(8)} won ${won.length} of ${n} (median ${won.length ? med(won).toFixed(1) : '-'} s) · deaths ${died[who]} · hearts lost median ${med(lost)}, mean ${mean(lost)}, worst ${Math.max(...lost)} · hearts left median ${med(left)}, mean ${mean(left)}, least ${Math.min(...left)}`);
    }
    Object.assign(WANDERER_ROW, restore);
    expect.soft(died.reader, 'reader').toBe(0);
    expect.soft(died.lights, 'lights').toBeLessThanOrEqual(Math.floor((3 * n) / 60));
  }, 3_600_000);
});
