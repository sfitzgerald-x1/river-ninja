// Combat depth benchmark (plan §10.3). Opt-in: MEASURE=1 npx vitest run src/mechanics/combat/depth.measure.test.ts
// prints the tables; without MEASURE only a small smoke subset runs (the bench works, the bots behave).
import { describe, expect, it } from 'vitest';
import type { AbilityId } from '../../core/contract';
import { createNinja } from '../enemies';
import { createHeavy } from '../heavy';
import { createArcher } from '../archer';
import { ABILITY, COMBAT, HEAVY as HEAVY_T, STROKES } from '../shared/tuning';
import { createPlayer } from '../player';
import type { PlayerOptions } from '../shared/player';
import { HEADER, LAYOUTS as LAYOUTS_, berserkPhaseFireBot, approachOpener, backKiterBot, berserkMashBot, circleMashBot, decentBot, diveLoopBot, fight, fireKiterBot, fixedLookBot, fromAbove, heavyMashBot, hintFor, kiteBot, mixedMashBot, panicBot, phaseAssassinBot, row, runCohort, skilledBot, slideLinkLoopBot, slideLoopBot, spamBot, sprintLoopBot, sprintMashBot, throwThenSword, withAbilities, withAbilityMash, withHeavyPlay, withKnockdown, withOpener, withPierce, withStrokes, type BotMaker, type FightOpts } from './bench';
import { DEPTH, DEPTH_OFF, type DepthConfig } from './depth';
import type { EnemySpawn } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { AT, makeArena } from './testing';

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
  it('OPENERS (lead ruling): the fair 12 m approach — run in / sprint opener / slide opener on 1, 2 and 4 blades; the loops; sprint-then-mash; the standard four; a slide loop on ONE blade (time down)', () => {
    if (env.ONLY && !'OPENERS'.startsWith(env.ONLY)) return;
    const OFF = { sprintChain: false, sprintKnockback: NaN, slideChain: false, downedBonus: 1 };
    const lines: string[] = [];
    for (const [title, cfg] of [
      ['openers ON (shipped)', {}],
      ['openers OFF (before)', OFF],
    ] as [string, Partial<DepthConfig>][]) {
      Object.assign(DEPTH, DEFAULTS, cfg);
      lines.push(`── OPENERS · ${title} · squad ring centre 12 m north, flat ground · 15 layouts`, HEADER);
      for (const size of [1, 2, 4])
        for (const [name, bot] of [
          ['run in (baseline)', approachOpener('run', skilledBot(hintFor()))],
          ['sprint opener', approachOpener('sprint', skilledBot(hintFor()), true)],
          ['slide opener', approachOpener('slide', skilledBot(hintFor()))],
        ] as [string, BotMaker][])
          lines.push(row(`${size} · ${name}`, runCohort({ ...base, bot, size, approach: 12, ground: 'flat' })));
      lines.push(`── standard 4-squad · ${title}`, HEADER);
      for (const [name, bot] of [
        ['SPRINT LOOP', sprintLoopBot],
        ['SLIDE LOOP', slideLoopBot],
        ['SPRINT then MASH (12 m)', sprintMashBot],
        ...bots(),
      ] as [string, BotMaker][])
        lines.push(row(name, runCohort({ ...base, bot, size: 4, ...(name.startsWith('SPRINT then') ? { approach: 12, ground: 'flat' as const } : {}) })));
      lines.push(row('SPAM (12 m approach, reference)', runCohort({ ...base, bot: spamBot, size: 4, approach: 12, ground: 'flat' })));
    }
    Object.assign(DEPTH, DEFAULTS);
    // knockdown immunity prevents a lock: the slide loop on ONE unkillable blade for 60 s — share of time down
    let down = 0;
    let steps = 0;
    const tough: FightOpts['enemy'] = (spawn, level, deps) => {
      const e = createNinja(spawn, level, deps);
      const h = (e as unknown as { health: { hp: number; max: number } }).health;
      h.hp = h.max = 99999;
      const up = e.update.bind(e);
      e.update = (ctx) => {
        up(ctx);
        steps++;
        if (e.view().anim === 'knockdown' || e.view().anim === 'getUp') down++;
      };
      return e;
    };
    const rs = [0, 1, 2].map((k) => fight({ ...base, enemy: tough, bot: slideLinkLoopBot, size: 1, radius: 4, offset: 0, seed: 301 + k, maxTime: 60, approach: 12, ground: 'flat' }));
    const cuts = 0;
    void cuts;
    lines.push(`── slide → light two → slide loop (slideLinkLoopBot) on ONE unkillable blade, 3 × 60 s: time down (knockdown + get-up) ${((100 * down) / Math.max(1, steps)).toFixed(1)} %; pips lost ${rs.map((r) => r.pipsLost).join(' / ')}; died ${rs.filter((r) => r.died).length} of 3`);
    console.log(lines.join('\n'));
    expect(true).toBe(true);
  }, 3_600_000);
  it('A2LOOP: the reviewer\'s Berserk → mash → Phase away → Fire loop, 3 four-blade + 3 six-blade fights (all three abilities)', () => {
    if (env.ONLY && !'A2LOOP'.startsWith(env.ONLY)) return;
    Object.assign(DEPTH, DEFAULTS);
    const lines = ['── A2LOOP · berserkPhaseFireBot · layouts 1–3 (seeds 101–103)'];
    for (const size of [4, 6]) {
      const rs = [0, 1, 2].map((k) => fight({ ...base, bot: berserkPhaseFireBot, size, radius: LAYOUTS_[k][0], offset: LAYOUTS_[k][1], seed: 101 + k, abilities: ['berserk', 'fire', 'phase'] }));
      lines.push(`${size}-squad: ${rs.map((r) => (r.won ? `WON ${r.clear.toFixed(2)} s, ${r.pipsLost} pips` : `lost (${r.pipsLost} pips${r.died ? ', died' : ''})`)).join(' · ')}`);
    }
    console.log(lines.join('\n'));
    expect(true).toBe(true);
  }, 600_000);
  it('GAUNTLET2 (A5): SPAM + all three on 30 DISTINCT three- and five-fight gauntlets (the seed drives spawns, reaction delay and wave gaps); DECENT / SKILLED + all three on 15 three-fight', () => {
    if (env.ONLY && !'GAUNTLET2'.startsWith(env.ONLY)) return;
    Object.assign(DEPTH, DEFAULTS);
    const ALL3 = ['berserk', 'fire', 'phase'] as const;
    const med = (xs: number[]) => { const v = [...xs].sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : NaN; };
    const lines = [`── GAUNTLET2 · distinct seeds (vary, reaction delay 0–${Number(env.REACT_MAX ?? 3)} frames) · splash 18/25 · Berserk cooldown from the effect's end`];
    const react = Number(env.REACT_MAX ?? 3);
    const run = (name: string, bot: BotMaker, waves: number, n: number, abil: readonly ('berserk' | 'fire' | 'phase')[] = ALL3) => {
      let berserks = 0;
      const counted: BotMaker = (rng) => {
        const b = bot(rng);
        return (s) => {
          for (const e of s.events) if ((e.type as string) === 'abilityUsed' && (e.p as { id?: string }).id === 'berserk') berserks++;
          return b(s);
        };
      };
      const rs = Array.from({ length: n }, (_, k) => fight({ ...base, bot: counted, size: 4, waves, radius: LAYOUTS_[k % 15][0], offset: LAYOUTS_[k % 15][1], seed: 1001 + k, vary: true, reactMax: react, abilities: [...abil] }));
      const won = rs.filter((r) => r.won);
      const fightOf = (r: (typeof rs)[number]) => (r.won ? waves : Math.min(waves, Math.floor(r.kills / 4) + 1));
      const deaths: Record<number, number> = {};
      for (const r of rs) if (!r.won) deaths[fightOf(r)] = (deaths[fightOf(r)] ?? 0) + 1;
      lines.push(`ROW ${name.padEnd(40)} ${won.length}/${n} · clear ${won.length ? med(won.map((r) => r.clear)).toFixed(2) : '—'} s · pips lost ${med(rs.map((r) => r.pipsLost))} (wins ${won.length ? med(won.map((r) => r.pipsLost)) : '—'}) · Berserks / run ${(berserks / n).toFixed(2)} · died in fight ${JSON.stringify(deaths)}`);
    };
    if (!env.SKIP_SPAM) {
      run('SPAM + all three · 3 fights', withAbilityMash(spamBot), 3, 30);
      run('SPAM + all three · 5 fights', withAbilityMash(spamBot), 5, 30);
    }
    run('DECENT + all three · 3 fights', withAbilities(decentBot(hintFor())), 3, 15);
    run('SKILLED + all three · 3 fights', withAbilities(skilledBot(hintFor())), 3, 15);
    run('SKILLED (no abilities) · 3 fights', skilledBot(hintFor()), 3, 15, []);
    console.log(lines.join('\n'));
    expect(true).toBe(true);
  }, 3_600_000);
  it('STROKES (V1): heavy-mash / mixed-mash, SKILLED with strokes; two heavy samurai (pierce shim); the heavy\'s risk', () => {
    if (env.ONLY && !'STROKES'.startsWith(env.ONLY)) return;
    Object.assign(DEPTH, DEFAULTS, { whiffCost: true, rhythm: true, riposte: true, footPlant: true });
    const lines = ['── STROKES · 4-squad · 15 layouts (ALL ON)', HEADER];
    for (const [name, bot] of [
      ['HEAVY-MASH', heavyMashBot],
      ['MIXED-MASH', mixedMashBot],
      ['SPAM (reference)', spamBot],
      ['SKILLED', skilledBot(hintFor())],
      ['SKILLED + strokes', withStrokes(skilledBot(hintFor()))],
    ] as [string, BotMaker][])
      lines.push(row(name, runCohort({ ...base, bot, size: 4 })));
    const heavy = withPierce(createHeavy, HEAVY_T.damageTaken);
    lines.push('── two heavy samurai (createHeavy + a local pierce shim applying armourMul) · 15 layouts', HEADER);
    for (const [name, bot] of [
      ['SKILLED light-only', skilledBot(hintFor())],
      ['SKILLED + strokes', withStrokes(skilledBot(hintFor()))],
    ] as [string, BotMaker][])
      lines.push(row(name, runCohort({ ...base, enemy: heavy, bot, size: 2 })));
    Object.assign(DEPTH, DEFAULTS);
    console.log(lines.join('\n'));
    expect(true).toBe(true);
  }, 1_800_000);
  it('STROKESVAR (V1 tuning probes): MIXED-MASH and SKILLED + strokes under candidate STROKES changes', () => {
    if (env.ONLY && !'STROKESVAR'.startsWith(env.ONLY)) return;
    Object.assign(DEPTH, DEFAULTS, { whiffCost: true, rhythm: true, riposte: true, footPlant: true });
    const H = STROKES.heavy as { chainStartup: number };
    const L = STROKES.link as { from: number };
    const keep = { chain: H.chainStartup, link: L.from };
    const lines = ['── STROKESVAR · 4-squad · 15 layouts', HEADER];
    for (const [name, chain, link] of [
      ['as shipped', keep.chain, keep.link],
      ['chainStartup = startup (0.28)', 0.28, keep.link],
      ['no H→L link', keep.chain, 99],
      ['both', 0.28, 99],
      ['link mash guard (shipped)', keep.chain, keep.link],
      ['NO mash guard', keep.chain, keep.link],
    ] as [string, number, number][]) {
      H.chainStartup = chain;
      L.from = link;
      DEPTH.linkMashGuard = name !== 'NO mash guard' && name !== 'as shipped';
      lines.push(row(`MIXED · ${name}`, runCohort({ ...base, bot: mixedMashBot, size: 4 })));
      lines.push(row(`SKILLED+str · ${name}`, runCohort({ ...base, bot: withStrokes(skilledBot(hintFor())), size: 4 })));
    }
    H.chainStartup = keep.chain;
    L.from = keep.link;
    Object.assign(DEPTH, DEFAULTS);
    console.log(lines.join('\n'));
    expect(true).toBe(true);
  }, 1_800_000);
  it('DIR (V2): back-slash kiter, circle-mash vs a lone blade, the heavy played right vs two heavy samurai', () => {
    if (env.ONLY && !'DIR'.startsWith(env.ONLY)) return;
    Object.assign(DEPTH, DEFAULTS, { whiffCost: true, rhythm: true, riposte: true, footPlant: true });
    const lines = ['── DIR · 15 layouts (ALL ON)', HEADER];
    lines.push(row('BACK-KITER · 4-squad', runCohort({ ...base, bot: backKiterBot, size: 4 })));
    lines.push(row('SPAM · lone blade', runCohort({ ...base, bot: spamBot, size: 1 })));
    lines.push(row('CIRCLE-MASH · lone blade', runCohort({ ...base, bot: circleMashBot, size: 1 })));
    const heavy = withPierce(createHeavy, HEAVY_T.damageTaken);
    lines.push(row('SKILLED light · 2 heavies', runCohort({ ...base, enemy: heavy, bot: skilledBot(hintFor()), size: 2 })));
    lines.push(row('SKILLED heavy-play · 2 hv', runCohort({ ...base, enemy: heavy, bot: withHeavyPlay(skilledBot(hintFor())), size: 2 })));
    Object.assign(DEPTH, DEFAULTS);
    console.log(lines.join('\n'));
    expect(true).toBe(true);
  }, 1_800_000);
  it('ARCHER (V2): time to the first hit on an archer 15 m away — walk + thrust, walk + plain swipe, sprint attack', () => {
    if (env.ONLY && !'ARCHER'.startsWith(env.ONLY)) return;
    Object.assign(DEPTH, DEFAULTS, { whiffCost: true, rhythm: true, riposte: true, footPlant: true });
    const lines = ['── ARCHER · one alert archer 15 m ahead, 10 offsets; time from the start to the first blade hit (median), pips lost'];
    for (const how of ['thrust', 'plain', 'sprint'] as const) {
      const times: number[] = [];
      let pips = 0;
      for (let k = 0; k < 10; k++) {
        const w = makeArena((o: PlayerOptions) => createPlayer(o), AT(-20 + (k - 5) * 0.3, -15), 0);
        const ar = createArcher({ id: 940, kind: 'ninja', class: 'archer', pos: AT(-20, 0), yaw: Math.PI, groupId: 9 } as EnemySpawn, w.sim.level, { shuriken: w.kit.shuriken });
        w.sim.add(ar);
        w.settle(2);
        ar.notice(w.sim.context(emptyInput(), FIXED_DT), { ...w.p.pos }, 'group');
        const hp0 = w.p.health.hp;
        let first = -1;
        let pressed = false;
        for (let s = 0; s < 600 && first < 0; s++) {
          const d = Math.hypot(ar.pos.x - w.p.pos.x, ar.pos.z - w.p.pos.z);
          const yaw = Math.atan2(ar.pos.x - w.p.pos.x, ar.pos.z - w.p.pos.z);
          const fire = !pressed && (how === 'sprint' ? d <= 4.5 : how === 'thrust' ? d <= STROKES.thrust.reach + STROKES.thrust.lungeMax : d <= 3.0);
          const i = w.input(how === 'sprint' ? ['forward', 'sprint'] : ['forward'], fire ? ['attack'] : []);
          i.cameraYaw = yaw;
          if (fire) pressed = true;
          else if (pressed && w.kit.combat.phase() === 'idle') pressed = false; // re-arm after a whiff
          w.step(i);
          if (w.events('hit').some((h) => h.targetId === 940 && h.attackerId === w.p.id)) first = s * FIXED_DT;
        }
        if (first >= 0) times.push(first);
        pips += hp0 - w.p.health.hp;
      }
      times.sort((a, b) => a - b);
      lines.push(`${how.padEnd(7)}: first hit ${times.length ? times[Math.floor(times.length / 2)].toFixed(2) : '—'} s (${times.length} / 10 reached), pips lost ${pips} in total`);
    }
    Object.assign(DEPTH, DEFAULTS);
    console.log(lines.join('\n'));
    expect(true).toBe(true);
  }, 600_000);
  it('BEARING (§11.10a): the four bots under the camera-bearing rule, and a bot that never turns its camera (4-squad)', () => {
    if (env.ONLY && !'BEARING'.startsWith(env.ONLY)) return;
    Object.assign(DEPTH, DEFAULTS, { whiffCost: true, rhythm: true, riposte: true, footPlant: true });
    const lines = ['── BEARING · 4-squad · 15 layouts (ALL ON)', HEADER];
    lines.push(row('SPAM', runCohort({ ...base, bot: spamBot, size: 4 })));
    lines.push(row('PANIC', runCohort({ ...base, bot: panicBot, size: 4 })));
    lines.push(row('DECENT', runCohort({ ...base, bot: decentBot(hintFor()), size: 4 })));
    lines.push(row('SKILLED', runCohort({ ...base, bot: skilledBot(hintFor()), size: 4 })));
    lines.push(row('FIXED-LOOK mash', runCohort({ ...base, bot: fixedLookBot, size: 4 })));
    Object.assign(DEPTH, DEFAULTS);
    console.log(lines.join('\n'));
    expect(true).toBe(true);
  }, 1_800_000);
  it('ABIL (V3): the abilities with the bench ABILITY SHIM (Player refuses hits while berserk; phased stealth) — fairness', () => {
    if (env.ONLY && !'ABIL'.startsWith(env.ONLY)) return;
    Object.assign(DEPTH, DEFAULTS, { whiffCost: true, rhythm: true, riposte: true, footPlant: true });
    const heavy = withPierce(createHeavy, HEAVY_T.damageTaken);
    const ALL: AbilityId[] = ['berserk', 'fire', 'phase'];
    const lines = ['── ABIL · 15 layouts (ALL ON) · abilities via the bench shim (the real Player honours them in movement v4)', HEADER];
    const runs: [string, BotMaker, number, FightOpts['enemy'], AbilityId[]][] = [
      ['SPAM (no abilities) · 4', spamBot, 4, createNinja, []],
      ['SPAM + berserk · 4', withAbilityMash(spamBot), 4, createNinja, ['berserk']],
      ['SPAM + fire · 4', withAbilityMash(spamBot), 4, createNinja, ['fire']],
      ['SPAM + phase · 4', withAbilityMash(spamBot), 4, createNinja, ['phase']],
      ['SPAM + all three · 4', withAbilityMash(spamBot), 4, createNinja, ALL],
      ['BERSERK-MASH · 4', berserkMashBot, 4, createNinja, ['berserk']],
      ['BERSERK-MASH · 6', berserkMashBot, 6, createNinja, ['berserk']],
      ['FIRE KITER · 4', fireKiterBot, 4, createNinja, ['fire']],
      ['PHASE-ASSASSIN · 4', phaseAssassinBot, 4, createNinja, ['phase']],
      ['SKILLED · 4', skilledBot(hintFor()), 4, createNinja, []],
      ['SKILLED + berserk · 4', withAbilities(skilledBot(hintFor())), 4, createNinja, ['berserk']],
      ['SKILLED + fire · 4', withAbilities(skilledBot(hintFor())), 4, createNinja, ['fire']],
      ['SKILLED + phase · 4', withAbilities(skilledBot(hintFor())), 4, createNinja, ['phase']],
      ['SKILLED + all · 4', withAbilities(skilledBot(hintFor())), 4, createNinja, ALL],
      ['SKILLED · 2 heavies', skilledBot(hintFor()), 2, heavy, []],
      ['SKILLED + all · 2 heavies', withAbilities(skilledBot(hintFor())), 2, heavy, ALL],
      ['SPAM + all · 2 heavies', withAbilityMash(spamBot), 2, heavy, ALL],
    ];
    for (const [name, bot, size, enemy, abilities] of runs) {
      const rs = runCohort({ ...base, enemy, bot, size, abilities });
      lines.push(row(name, rs));
      if (name.startsWith('PHASE-ASSASSIN')) {
        const all = rs.reduce((a, r) => a + (r.assassinations ?? 0), 0);
        const uses = rs.reduce((a, r) => a + (r.phaseUses ?? 0), 0);
        lines.push(`   phase-assassin: ${all} assassinations over ${uses} still phases (${(all / Math.max(1, uses)).toFixed(2)} per charge cycle)`);
      }
    }
    Object.assign(DEPTH, DEFAULTS);
    console.log(lines.join('\n'));
    expect(true).toBe(true);
  }, 3_600_000);
  it('GAUNTLET (V3): three 4-squads in a row, 8 s between, pips / charges / cooldowns carried (no heal); abilities via the shim', () => {
    if (env.ONLY && !'GAUNTLET'.startsWith(env.ONLY)) return;
    Object.assign(DEPTH, DEFAULTS, { whiffCost: true, rhythm: true, riposte: true, footPlant: true });
    const ALL: AbilityId[] = ['berserk', 'fire', 'phase'];
    const FD = ABILITY.fire as { damage: number };
    const keep = FD.damage;
    const g = { waves: 3, waveGap: 8, size: 4, enemy: createNinja };
    const lines = ['── GAUNTLET · 3 × 4-squad, 8 s apart, carry-over · 15 runs (ALL ON) · REAL seams (no shim) · clear = first alert → last kill', HEADER];
    let steps = 0;
    let blocked = 0;
    const run = (name: string, bot: BotMaker, abilities: AbilityId[]) => {
      const rs = runCohort({ ...base, ...g, bot, abilities });
      steps += rs.reduce((a, r) => a + (r.phaseSteps ?? 0), 0);
      blocked += rs.reduce((a, r) => a + (r.phaseBlocked ?? 0), 0);
      lines.push(row(name, rs));
    };
    run('SPAM', spamBot, []);
    run('SPAM + berserk', withAbilityMash(spamBot), ['berserk']);
    run('SPAM + all three', withAbilityMash(spamBot), ALL);
    for (const dmg of [18]) {
      FD.damage = dmg;
      run(`SPAM + fire (damage ${dmg})`, withAbilityMash(spamBot), ['fire']);
      run(`SPAM + all three (fire ${dmg})`, withAbilityMash(spamBot), ALL);
      run(`DECENT + all three (fire ${dmg})`, withAbilities(decentBot(hintFor())), ALL);
      run(`SKILLED + all three (fire ${dmg})`, withAbilities(skilledBot(hintFor())), ALL);
    }
    FD.damage = keep;
    run('DECENT', decentBot(hintFor()), []);
    run('SKILLED', skilledBot(hintFor()), []);
    lines.push(`   Phase steps: ${steps} taken, ${blocked} refused by the motor (snapResult 'blocked')`);
    Object.assign(DEPTH, DEFAULTS);
    console.log(lines.join('\n'));
    expect(true).toBe(true);
  }, 3_600_000);
  it('OPENERS (V3): sprint / slide openers against the REAL blades (enemies v4.2 knockdown and push), with retune candidates', () => {
    if (env.ONLY && !'OPENERS'.startsWith(env.ONLY)) return;
    const SA = COMBAT.sprintAttack as { recovery: number; recoveryHit: number };
    const keep = { rec: SA.recovery, hit: SA.recoveryHit };
    const lines = ['── OPENERS · 4-squad · 15 layouts (ALL ON) · real blades', HEADER];
    for (const [name, rec, hit, chain] of [
      ['as on main', keep.rec, keep.hit, false],
      ['sprint recovery 0.32 / hit 0.22', 0.32, 0.22, false],
      ['slide chains into light two', keep.rec, keep.hit, true],
      ['both', 0.32, 0.22, true],
    ] as [string, number, number, boolean][]) {
      SA.recovery = rec;
      SA.recoveryHit = hit;
      Object.assign(DEPTH, DEFAULTS, { whiffCost: true, rhythm: true, riposte: true, footPlant: true, slideChain: chain });
      lines.push(row(`SKILLED · ${name}`, runCohort({ ...base, enemy: createNinja, bot: skilledBot(hintFor()), size: 4 })));
      lines.push(row(`  sprint opener · ${name}`, runCohort({ ...base, enemy: createNinja, bot: withOpener('sprint', skilledBot(hintFor())), size: 4 })));
      lines.push(row(`  slide opener · ${name}`, runCohort({ ...base, enemy: createNinja, bot: withOpener('slide', skilledBot(hintFor())), size: 4 })));
    }
    SA.recovery = keep.rec;
    SA.recoveryHit = keep.hit;
    Object.assign(DEPTH, DEFAULTS);
    console.log(lines.join('\n'));
    expect(true).toBe(true);
  }, 3_600_000);
  it('RISK (V1): a neutral heavy started 0 / 0.2 / 0.4 s into an alert blade\'s slash tell, 2.2 m away — who lands first', () => {
    if (env.ONLY && !'RISK'.startsWith(env.ONLY)) return;
    Object.assign(DEPTH, DEFAULTS, { whiffCost: true, rhythm: true, riposte: true, footPlant: true });
    const lines = ['── RISK · one alert blade at 2.2 m, 12 trials per delay (the blade\'s own timing varies with its AI)'];
    for (const delay of [0, 0.2, 0.4]) {
      let heavyFirst = 0;
      let interrupted = 0;
      let none = 0;
      for (let k = 0; k < 12; k++) {
        const w = makeArena((o: PlayerOptions) => createPlayer(o), AT(-20, 0), 0);
        const n = createNinja({ id: 900, kind: 'ninja', pos: AT(-20 + (k - 6) * 0.05, 2.2), yaw: Math.PI, groupId: 9 } as EnemySpawn, w.sim.level, { shuriken: w.kit.shuriken });
        w.sim.add(n);
        (n as unknown as { notice(c: unknown, at: Vec3, r: string): void }).notice(w.sim.context(emptyInput(), FIXED_DT), { ...w.p.pos }, 'group');
        w.p.health.invuln = 0;
        let t0 = -1;
        for (let s = 0; s < 400 && t0 < 0; s++) {
          w.step();
          const v = n.view();
          if (v.telegraph || v.anim === 'windup') t0 = s;
        }
        if (t0 < 0) {
          none++;
          continue;
        }
        w.step(emptyInput(), Math.round(delay / FIXED_DT));
        w.step(w.input([], ['heavy' as never]));
        let first: 'heavy' | 'blade' | null = null;
        for (let s = 0; s < 60 && !first; s++) {
          w.step();
          if (w.events('playerDamaged').length) first = 'blade';
          else if (w.events('hit').some((h) => h.targetId === 900 && h.attackerId === w.p.id)) first = 'heavy';
        }
        if (first === 'heavy') heavyFirst++;
        else if (first === 'blade') interrupted++;
        else none++;
      }
      lines.push(`delay ${delay.toFixed(1)} s: heavy lands first ${heavyFirst} / 12 · interrupted by the slash ${interrupted} / 12 · neither ${none}`);
    }
    Object.assign(DEPTH, DEFAULTS);
    console.log(lines.join('\n'));
    expect(true).toBe(true);
  }, 600_000);
  it('kiting (back away + throw), baseline', () => {
    if (env.ONLY && !'KITE'.startsWith(env.ONLY)) return;
    console.log(table('BASELINE kite', 4, DEPTH_OFF, [['KITE', kiteBot]]));
    expect(true).toBe(true);
  }, 900_000);
});
