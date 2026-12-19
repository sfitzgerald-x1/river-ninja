// The Shogun master fairness bench: REAL player + REAL kit + the PRODUCTION abilities (bots.ts; an honest-reaction decent
// bot). Always on: a smoke (3 + 3 fights). MEASURE=1: the gated rows, 20 seeds each, asserting the gates (run once,
// `--maxWorkers=1`). MEASURE=1 MEASURE_DIAG=1: the diagnostic rows.
import { describe, expect, it } from 'vitest';
import { SHOGUN_MASTER as M } from '../../shared/tuning';
import { masterFight, type Abilities, type FightOptions, type MasterBot, type MasterFight } from './bots';

const ENV = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const MEASURE = ENV.MEASURE === '1';
// MASTER_OVERRIDE='{"chainRange":2.9,"hp":460}': a candidate's shared numbers, applied IN MEMORY for this bench only (the
// Mechanics Lead puts the winner into shared tuning)
const OVERRIDE = ENV.MASTER_OVERRIDE ? (JSON.parse(ENV.MASTER_OVERRIDE) as { chainRange?: number; hp?: number }) : null;
function withOverride<T>(f: () => T): T {
  const mm = M as unknown as { hp: number; chain: { range: number } };
  const keep = { hp: mm.hp, range: mm.chain.range };
  if (OVERRIDE?.hp !== undefined) mm.hp = OVERRIDE.hp;
  if (OVERRIDE?.chainRange !== undefined) mm.chain.range = OVERRIDE.chainRange;
  try {
    return f();
  } finally {
    mm.hp = keep.hp;
    mm.chain.range = keep.range;
  }
}
const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const count = (xs: string[]) => {
  const o: Record<string, number> = {};
  for (const x of xs) o[x] = (o[x] ?? 0) + 1;
  return o;
};
const merge = (rs: Record<string, number>[]) => {
  const o: Record<string, number> = {};
  for (const r of rs) for (const [k, v] of Object.entries(r)) o[k] = (o[k] ?? 0) + v;
  return o;
};
const ALL: Abilities = { berserk: true, fire: true, phase: true };
const NONE: Abilities = { berserk: false, fire: false, phase: false };

function row(label: string, kind: MasterBot, seeds: number, opts: FightOptions = {}, seedLabel = label, breakStun?: number) {
  const fights: MasterFight[] = [];
  const mf = M.fire as unknown as { breakStun: number };
  const keepStun = mf.breakStun;
  if (breakStun !== undefined) mf.breakStun = breakStun;
  // distinct seeds per row (the row's label offsets them)
  const base = [...seedLabel].reduce((a, c) => a + c.charCodeAt(0), 0) * 101;
  try {
    for (let s = 0; s < seeds; s++) fights.push(masterFight(kind, base + s, opts));
  } finally {
    mf.breakStun = keepStun;
  }
  const wins = fights.filter((f) => f.won);
  const losses = fights.filter((f) => f.died);
  const r = {
    label,
    wins: wins.length,
    seeds,
    winT: median(wins.map((f) => f.t)),
    winPips: median(wins.map((f) => f.pipsLost)),
    winTaken: median(wins.map((f) => f.damageEvents)),
    winTakenMax: wins.length ? Math.max(...wins.map((f) => f.damageEvents)) : NaN,
    lossPhases: count(losses.map((f) => `p${f.phaseReached}`)),
    timeouts: fights.filter((f) => !f.won && !f.died).length,
    killers: count(losses.map((f) => f.killer ?? '?')),
    uses: Object.fromEntries(Object.entries(merge(fights.map((f) => f.uses))).map(([k, v]) => [k, +(v / seeds).toFixed(1)])),
    casts: sum(fights.map((f) => f.casts)),
    castsCompleted: sum(fights.map((f) => f.castsCompleted)),
    firePips: sum(fights.map((f) => f.firePips)),
    phase2: median(fights.filter((f) => f.phase2Time > 0).map((f) => f.phase2Time)),
    regenSuppressed: sum(fights.map((f) => f.regenSuppressed)),
    stunDamage: sum(fights.map((f) => f.stunDamage)),
    minutes: sum(fights.map((f) => f.t)) / 60,
    dmgBySource: merge(fights.map((f) => f.dmgBySource)),
    deaths: fights.filter((f) => f.died).length,
    otherEnds: merge(fights.map((f) => f.otherEnds)),
    castFire: { thrown: sum(fights.map((f) => f.castFire.thrown)), direct: sum(fights.map((f) => f.castFire.direct)), splash: sum(fights.map((f) => f.castFire.splash)) },
    broken: merge(fights.map((f) => f.broken)),
    berserkWindows: sum(fights.map((f) => f.berserkWindows)),
    berserkDamage: sum(fights.map((f) => f.berserkDamage)),
    berserkTurned: sum(fights.map((f) => f.berserkTurned)),
    fire: [0, 1, 2].map((i) => ({
      applied: sum(fights.map((f) => f.fireOnHim[i].applied)),
      refused: sum(fights.map((f) => f.fireOnHim[i].refused)),
      evaded: sum(fights.map((f) => f.fireOnHim[i].evaded)),
    })),
    deflects: [0, 1, 2].map((i) => sum(fights.map((f) => f.deflects[i]))),
    stalls: fights.flatMap((f) => f.stalls),
    lostTime: sum(fights.map((f) => f.lostTime)),
    phaseSteps: sum(fights.map((f) => f.phaseSteps)),
    stepsThroughFire: sum(fights.map((f) => f.phaseStepsThroughFire)),
    closeHits: sum(fights.map((f) => f.closeHits)),
  };
  console.log(
    `[master] ${label.padEnd(30)} wins ${r.wins}/${seeds} · median win ${r.winT.toFixed(1)} s · pips TAKEN (wins, median / max) ${r.winTaken} / ${r.winTakenMax} · net pips lost after regen ${r.winPips} · timeouts ${r.timeouts} · loss phases ${JSON.stringify(r.lossPhases)} · killers ${JSON.stringify(r.killers)}`,
  );
  console.log(
    `[master]   deaths ${r.deaths} · timeouts ${r.timeouts} · damage to him per minute by source ${Object.entries(r.dmgBySource)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} ${(v / r.minutes).toFixed(1)}`)
      .join(' · ')}`,
  );
  console.log(
    `[master]   uses/fight ${JSON.stringify(r.uses)} · casts started ${r.casts} completed ${r.castsCompleted} broken ${JSON.stringify(r.broken)} · pips lost to his fire ${r.firePips} (${(r.firePips / seeds).toFixed(2)}/fight) · median time in phase 2 ${r.phase2.toFixed(1)} s · regen suppressed ${r.regenSuppressed} · damage in break stuns ${(r.stunDamage / seeds).toFixed(1)}/fight · casts ended otherwise ${JSON.stringify(r.otherEnds)} · Fire at a casting master: thrown ${r.castFire.thrown} direct ${r.castFire.direct} splash-only ${r.castFire.splash} · berserk windows ${r.berserkWindows} dmg ${r.berserkDamage} (${r.berserkWindows ? (r.berserkDamage / r.berserkWindows).toFixed(1) : '-'}/window) his hits turned ${r.berserkTurned}`,
  );
  console.log(
    `[master]   fire on him p1/p2/p3 ${r.fire.map((f) => `${f.applied}a/${f.refused}r/${f.evaded}e`).join(' ')} · deflects p1/p2/p3 ${r.deflects.join('/')} · phase steps ${r.phaseSteps} through fire ${r.stepsThroughFire} · lost ${r.lostTime.toFixed(1)} s · stalls n ${r.stalls.length} median ${median(r.stalls).toFixed(2)} max ${r.stalls.length ? Math.max(...r.stalls).toFixed(2) : '-'} · close hit pairs ${r.closeHits}`,
  );
  {
    // (SHOGUN-PRESENCE) his attack MIX and commit rate, and the player's damage taken by his attack
    const mix = merge(fights.map((f) => f.attackMix));
    const starts = sum(Object.values(mix));
    const fightTime = sum(fights.map((f) => f.t));
    const byAttack = merge(fights.map((f) => f.byAttack));
    const id = fights.reduce((a, f) => ({ frames: a.frames + f.idle.frames, distSum: a.distSum + f.idle.distSum, inSwordReach: a.inSwordReach + f.idle.inSwordReach, inWhiff: a.inWhiff + f.idle.inWhiff, feints: a.feints + f.idle.feints }), { frames: 0, distSum: 0, inSwordReach: 0, inWhiff: 0, feints: 0 });
    console.log(
      `[master]   idle: mean distance to the player ${(id.distSum / (id.frames || 1)).toFixed(2)} m · inside the player's sword reach ${((100 * id.inSwordReach) / (id.frames || 1)).toFixed(0)} % · inside his counter's trigger distance ${((100 * id.inWhiff) / (id.frames || 1)).toFixed(0)} % · feints ${((60 * id.feints) / (fightTime || 1)).toFixed(2)} per minute`,
    );
    console.log(
      `[master]   his attack starts ${starts} (${JSON.stringify(Object.fromEntries(Object.entries(mix).map(([k, v]) => [k, `${v} (${((100 * v) / (starts || 1)).toFixed(0)} %)`])))}) · mean time between attack starts ${(fightTime / (starts || 1)).toFixed(2)} s · player damage by his attack ${JSON.stringify(byAttack)}`,
    );
  }
  return r;
}

describe('the Shogun master bench (real player + kit + production abilities)', () => {
  it('always on (smoke): spam + all three loses 3 of 3; skilled + all three wins 3 of 3; no two hits on the player within 0.25 s', () => {
    // (own seeds: the smoke must be deterministic, not a sample of the 20-fight row's 2 losses)
    const spam = row('smoke: spam + all three', 'spam', 3, { abilities: ALL });
    const skilled = row('smoke: skilled + all three', 'skilled', 3, { abilities: ALL });
    expect(spam.wins).toBe(0);
    expect(skilled.wins).toBe(3);
    expect(spam.closeHits + skilled.closeHits).toBe(0);
  }, 900_000);

  // THE GATES (the Mechanics Lead's rulings, SHOGUN-PRESENCE; the player always reaches him with all three abilities).
  // EVERY ROW THAT GATES A DECISION RUNS ON 40 SEEDS (20 were too few: 17 against 19 of 20 was noise at 40):
  // decent + all three 30–36 of 40 with a median win ≤ 125 s; skilled + all three ≥ 36 of 40 losing ≤ 2 pips (median) —
  // its win TIME is reported, not gated (main's own skilled median is ≈ 150 s); spam / aimed mash / BERSERK RUSH ≤ 1 of 40;
  // the FIRE CAMPER 0 of 40; skilled faster with the abilities than without; never two hits within 0.25 s.
  it.runIf(MEASURE)('MEASURE: the gated rows (40 seeds)', () =>
    withOverride(() => {
      if (OVERRIDE) console.log(`[master] shared override in memory: ${JSON.stringify(OVERRIDE)}`);
      const spam = row('spam + all three', 'spam', 40, { abilities: ALL });
      const aimed = row('aimed mash + all three', 'aimed', 40, { abilities: ALL });
      const decent = row('decent + all three', 'decent', 40, { abilities: ALL });
      const skilled = row('skilled + all three', 'skilled', 40, { abilities: ALL });
      const skilledNone = row('skilled, no abilities', 'skilled', 40, { abilities: NONE });
      const camper = row('FIRE CAMPER', 'fireCamper', 40);
      const rush = row('BERSERK RUSH', 'berserkRush', 40, { abilities: ALL });
      for (const r of [spam, aimed, decent, skilled, skilledNone, camper, rush]) expect(r.closeHits, r.label).toBe(0);
      expect(spam.wins).toBeLessThanOrEqual(1);
      expect(aimed.wins).toBeLessThanOrEqual(1);
      expect(decent.wins).toBeGreaterThanOrEqual(30);
      expect(decent.wins).toBeLessThanOrEqual(36);
      expect(decent.winT).toBeLessThanOrEqual(125);
      expect(skilled.wins).toBeGreaterThanOrEqual(36);
      expect(skilled.winTaken).toBeLessThanOrEqual(2);
      expect(camper.wins).toBe(0); // (pinned as a row: his phase-3 shadow steps against a camper come up by chance)
      expect(rush.wins).toBeLessThanOrEqual(1);
      expect(skilled.winT).toBeLessThan(skilledNone.winT);
    }),
    7_200_000,
  );

  // DIAGNOSTICS (reported, gate nothing): the base kit alone, the carry-over arrival, regeneration off, the still Phase.
  // MEASURE_DIAG=1 (ROWS='regex' picks a subset).
  it.runIf(MEASURE && ENV.MEASURE_DIAG === '1')('MEASURE_DIAG: diagnostic rows (20 seeds)', () =>
    withOverride(() => {
      const carry = { pips: 3, berserkOnCooldown: true };
      const only = ENV.ROWS ? new RegExp(ENV.ROWS) : null;
      const pick = (l: string) => !only || only.test(l);
      const rows = [
        pick('decent, no abilities') && row('decent, no abilities', 'decent', 20, { abilities: NONE }),
        pick('decent + all three, REGEN OFF') && row('decent + all three, REGEN OFF', 'decent', 20, { abilities: ALL, noRegen: true }, 'decent + all three'),
        pick('CARRY decent (3 pips, X on cd)') && row('CARRY decent (3 pips, X on cd)', 'decent', 20, { abilities: ALL, carry }),
        pick('CARRY skilled (3 pips, X on cd)') && row('CARRY skilled (3 pips, X on cd)', 'skilled', 20, { abilities: ALL, carry }),
        pick('probe: still Phase (skilled)') && row('probe: still Phase (skilled)', 'phaseStill', 10, { abilities: ALL }),
      ];
      for (const r of rows) if (r) expect(r.closeHits).toBe(0);
    }),
    7_200_000,
  );
});
