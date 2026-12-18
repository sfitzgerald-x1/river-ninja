// The Shogun master fairness bench: REAL player + REAL kit + the PRODUCTION abilities (bots.ts). Always on: a light
// subset. MEASURE=1: the full table, 20 seeds per row (run once, `--maxWorkers=1`).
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

function row(label: string, kind: MasterBot, seeds: number, opts: FightOptions = {}) {
  const fights: MasterFight[] = [];
  // distinct seeds per row (the row's label offsets them)
  const base = [...label].reduce((a, c) => a + c.charCodeAt(0), 0) * 101;
  for (let s = 0; s < seeds; s++) fights.push(masterFight(kind, base + s, opts));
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
    `[master]   uses/fight ${JSON.stringify(r.uses)} · casts ${r.casts} broken ${JSON.stringify(r.broken)} · berserk windows ${r.berserkWindows} dmg ${r.berserkDamage} (${r.berserkWindows ? (r.berserkDamage / r.berserkWindows).toFixed(1) : '-'}/window) his hits turned ${r.berserkTurned}`,
  );
  console.log(
    `[master]   fire on him p1/p2/p3 ${r.fire.map((f) => `${f.applied}a/${f.refused}r/${f.evaded}e`).join(' ')} · deflects p1/p2/p3 ${r.deflects.join('/')} · phase steps ${r.phaseSteps} through fire ${r.stepsThroughFire} · lost ${r.lostTime.toFixed(1)} s · stalls n ${r.stalls.length} median ${median(r.stalls).toFixed(2)} max ${r.stalls.length ? Math.max(...r.stalls).toFixed(2) : '-'} · close hit pairs ${r.closeHits}`,
  );
  return r;
}

describe('the Shogun master bench (real player + kit + production abilities)', () => {
  it('always on: spam and the aimed masher (all three abilities) lose; no two hits on the player within 0.25 s', () => {
    const spam = row('spam + all three', 'spam', 2, { abilities: ALL });
    const aimed = row('aimed mash + all three', 'aimed', 2, { abilities: ALL });
    expect(spam.wins + aimed.wins).toBe(0);
    expect(spam.closeHits + aimed.closeHits).toBe(0);
  }, 600_000);

  it.runIf(MEASURE)('MEASURE: every row (20 seeds)', () =>
    withOverride(() => {
      if (OVERRIDE) console.log(`[master] shared override in memory: ${JSON.stringify(OVERRIDE)}`);
      const carry = { pips: 3, berserkOnCooldown: true };
      const only = ENV.ROWS ? new RegExp(ENV.ROWS) : null;
      const pick = (l: string) => !only || only.test(l);
      const rows = [
        pick('spam + all three') && row('spam + all three', 'spam', 20, { abilities: ALL }),
        pick('aimed mash + all three') && row('aimed mash + all three', 'aimed', 20, { abilities: ALL }),
        pick('decent + all three') && row('decent + all three', 'decent', 20, { abilities: ALL }),
        pick('decent, no abilities') && row('decent, no abilities', 'decent', 20, { abilities: NONE }),
        pick('skilled + all three') && row('skilled + all three', 'skilled', 20, { abilities: ALL }),
        pick('skilled, no abilities') && row('skilled, no abilities', 'skilled', 20, { abilities: NONE }),
        pick('FIRE CAMPER') && row('FIRE CAMPER', 'fireCamper', 20),
        pick('BERSERK RUSH') && row('BERSERK RUSH', 'berserkRush', 20, { abilities: ALL }),
        pick('CARRY decent (3 pips, X on cd)') && row('CARRY decent (3 pips, X on cd)', 'decent', 20, { abilities: ALL, carry }),
        pick('CARRY skilled (3 pips, X on cd)') && row('CARRY skilled (3 pips, X on cd)', 'skilled', 20, { abilities: ALL, carry }),
        pick('probe: still Phase (skilled)') && row('probe: still Phase (skilled)', 'phaseStill', 10, { abilities: ALL }),
      ];
      for (const r of rows) if (r) expect(r.closeHits).toBe(0);
    }),
    7_200_000,
  );
});
