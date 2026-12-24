// THE WALLED VILLAGE's FIGHTS, MEASURED. EVERY ATTEMPT IS ITS OWN RUN ON A FRESH LEVEL: everybody alive, the ink cache full; 40 attempts or more a judged row.
// The design lead's rows and bars (2026-12-22), fixed before the first run on this level. The real player with the shared fighter
// (combat/fighter.ts) walks the village's road and fights: the three reds before the bridge, the rice camp, the village squad, the
// berserker. How he plays, walks and climbs: villageFights.testkit.ts. The game's own rules, nothing overridden but what he carries:
//   no heart comes back by waiting; Berserk always, Phase never; three kits (hearts + shurikens): 4+3, 5+4, 5+5.
// JUDGED, the decent player at 4+3 and 5+4:
//   (A) stretch: from the River shrine to the berserker's fall: 36 of 40 attempts succeed, the median success within 4 minutes;
//   (B) bridge, camp, squad, duel: each alone from full hearts, everybody else there: no death in 60, and nobody of another fight wakes;
//   both: never more than five awake at once, and the berserker never together with one of the camp.
// PRINTED ONLY: kit 5+5, and the ordinary player (PROVISIONAL: nobody has agreed who he is).
// An attempt that gets nowhere for 60 s is STUCK: a fault of the test player, no death. More than 1 in 40 of them fails any row, a
// printed one too: its numbers would mean nothing.
// All rows with JOURNEY_LONG=1; without it three attempts of the camp, so that the file proves itself. One row at home:
//   VF_ROW='squad decent 4+3' (or the beginning of its name; 'all': the three fights inside the wall)  VF_N=1  VF_SEED=17 (the first
//   attempt's)  VF_TRACE=1  npx vitest run src/world/journey/villageFights.measure.test.ts
import { afterAll, describe, expect, it } from 'vitest';
import { HEALTH_RULES } from '../../mechanics/player/player';
import { REWARD } from '../../mechanics/shared/tuning';
import { longForm } from './mode';
import { keepersOn, SUMMER_KEEPERS, TOWN_FIGHTS } from './summerFights';
import { DECENT, FIGHTS, freshLevel, kitName, OF, ORDINARY, play, restore, type Attempt, type Kit, type Plan } from './villageFights.testkit';

const ENV = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const HOUR = 3_600_000;

interface Row extends Plan { name: string; n: number; bar: 'stretch' | 'single' | null; home?: boolean }
const KITS: readonly Kit[] = [{ hearts: 4, shurikens: 3 }, { hearts: 5, shurikens: 4 }, { hearts: 5, shurikens: 5 }];
const JUDGED = KITS.slice(0, 2);
const stretch = (kit: Kit, player = DECENT): Row => ({ name: `stretch ${player.name} ${kitName(kit)}`, fights: FIGHTS, kit, player, n: 40, bar: player === DECENT && JUDGED.includes(kit) ? 'stretch' : null });
const singles = (kit: Kit): Row[] => FIGHTS.map((f) => ({ name: `${f} ${DECENT.name} ${kitName(kit)}`, fights: [f], kit, player: DECENT, n: 60, bar: JUDGED.includes(kit) ? 'single' : null }));
/** the judged rows first: whatever stops the run, they are done */
const ROWS: Row[] = [
  ...JUDGED.map((k) => stretch(k)),
  ...JUDGED.flatMap(singles),
  stretch(KITS[2]),
  ...singles(KITS[2]),
  ...KITS.map((k) => stretch(k, ORDINARY)),
  { name: `all ${DECENT.name} ${kitName(KITS[1])}`, fights: ['camp', 'squad', 'duel'], without: ['bridge'], kit: KITS[1], player: DECENT, n: 40, bar: null, home: true },
];
const SHORT: Row = { ...singles(KITS[1])[1], name: 'short: three attempts of the camp', n: 3, bar: null };
const rows = ENV.VF_ROW ? ROWS.filter((r) => r.name.startsWith(ENV.VF_ROW!)) : longForm() ? ROWS.filter((r) => !r.home) : [SHORT];
if (!rows.length) throw new Error(`no row '${ENV.VF_ROW}'; there are: ${ROWS.map((r) => r.name).join(', ')}`);

const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
const num = (v: number, digits = 0) => (Number.isFinite(v) ? v.toFixed(digits) : '-');
const tally = (words: string[]) => {
  const m = new Map<string, number>();
  for (const w of words) m.set(w, (m.get(w) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]).map(([w, n]) => `${w} x${n}`).join(', ') || 'none';
};

/** The row's one line, and one for every attempt that failed. */
function lines(row: Row, rs: Attempt[]): string[] {
  const won = rs.filter((r) => r.end === 'cleared');
  const died = rs.filter((r) => r.end === 'died');
  const each = (g: (f: (typeof FIGHTS)[number]) => string | number) => row.fights.map((f) => `${f} ${g(f)}`).join(', ');
  const hits: Record<string, number> = {};
  for (const r of rs) for (const [id, n] of Object.entries(r.hits)) hits[id] = (hits[id] ?? 0) + n;
  const worst = rs.reduce((a, b) => (b.most.n > a.most.n ? b : a));
  const both = rs.filter((r) => r.withCamp);
  return [
    [
      `VILLAGE ${row.fights.length > 1 ? row.name.split(' ')[0] : row.fights[0]}`, row.player.name, `${row.kit.hearts} hearts + ${row.kit.shurikens} shurikens`,
      row.bar ? 'judged' : 'printed only',
      `cleared ${won.length} of ${rs.length}, died ${died.length}, stuck ${rs.length - won.length - died.length}`,
      `deaths by fight: ${tally(died.map((r) => r.at))}`,
      `hearts lost (median): ${each((f) => num(med(rs.map((r) => r.lost[f]))))}`,
      `hearts left as each begins (median): ${each((f) => num(med(rs.flatMap((r) => r.leftAt[f] ?? []))))}; at the end of a success ${num(med(won.map((r) => r.left)))}`,
      `seconds of a success: median ${num(med(won.map((r) => r.secs)))}, longest ${won.length ? num(Math.max(...won.map((r) => r.secs))) : '-'}`,
      `hits by: ${Object.entries(hits).sort((a, b) => b[1] - a[1]).map(([id, n]) => `${id} x${n}`).join(', ') || 'nobody'}`,
      `most awake at once: median ${num(med(rs.map((r) => r.most.n)))}, most ${worst.most.n} (${worst.most.who || 'nobody'}, #${worst.seed})`,
      `berserker awake with the camp: ${both.length ? both.map((r) => `#${r.seed} ${r.withCamp}`).join(', ') : 'never'}`,
      `woken out of turn: ${tally(rs.flatMap((r) => r.woke))}`,
      `assassinations ${rs.reduce((t, r) => t + r.assassinations, 0)}`, `shurikens thrown ${rs.reduce((t, r) => t + r.thrown, 0)}`,
      `ink cache taken in ${rs.filter((r) => r.cache).length} of ${rs.length}`,
      `archers: ${tally(rs.flatMap((r) => Object.entries(r.archers).map(([id, how]) => `${id} ${how}`)))}`,
    ].join(' | '),
    ...rs.filter((r) => r.end !== 'cleared').map((r) => `  #${r.seed} ${r.end} in the ${r.at} after ${num(r.secs)} s, ${r.end === 'died' ? 'by' : 'last struck by'} ${r.by || 'nobody'}, at ${r.where}; got nowhere for the last ${num(r.idle)} s`),
  ];
}

/** What the row misses. */
function misses(row: Row, rs: Attempt[]): string[] {
  const bad: string[] = [];
  const stuck = rs.filter((r) => r.end === 'stuck').length;
  if (stuck > rs.length / 40) bad.push(`THE TOOL: ${stuck} of ${rs.length} attempts stuck (at most 1 in 40)`);
  if (!row.bar) return bad;
  const crowd = rs.filter((r) => r.most.n > 5);
  if (crowd.length) bad.push(`more than five awake at once: ${crowd.map((r) => `#${r.seed} ${r.most.who}`).join(', ')}`);
  const both = rs.filter((r) => r.withCamp);
  if (both.length) bad.push(`the berserker awake with the camp: ${both.map((r) => `#${r.seed} ${r.withCamp}`).join(', ')}`);
  if (row.bar === 'stretch') {
    const won = rs.filter((r) => r.end === 'cleared');
    const need = Math.ceil((rs.length * 36) / 40);
    if (won.length < need) bad.push(`${won.length} of ${rs.length} succeed (at least ${need})`);
    const secs = med(won.map((r) => r.secs));
    if (won.length && secs > 240) bad.push(`the median success takes ${num(secs)} s (at most 240)`);
  } else {
    const died = rs.filter((r) => r.end === 'died');
    if (died.length) bad.push(`${died.length} deaths in ${rs.length} (none): ${died.map((r) => `#${r.seed} by ${r.by}`).join(', ')}`);
    const woke = rs.filter((r) => r.woke.length);
    if (woke.length) bad.push(`others wake in ${woke.length} of ${rs.length} (none): ${tally(woke.flatMap((r) => r.woke))}`);
  }
  return bad;
}

describe("the walled village's fights, measured", () => {
  afterAll(restore);

  it('what the rows stand on: no heart by waiting; the roster, the camp, the berserker and the cache are the level\'s own', () => {
    expect([REWARD.regenByWaiting, HEALTH_RULES.regenByWaiting]).toEqual([false, false]);
    const l = freshLevel();
    expect(l.spawns.enemies.map((e) => e.id).sort()).toEqual(Object.keys(OF).map(Number).sort());
    expect([l.spawns.enemies.length, freshLevel(['bridge']).spawns.enemies.length]).toEqual([12, 9]);
    const F = TOWN_FIGHTS;
    const at = (id: number) => { const e = l.spawns.enemies.find((q) => q.id === id)!; return [e.class, e.groupId, e.pos.x, e.pos.z]; };
    expect(at(F.duel.id)).toEqual(['berserker', 206, ...F.duel.at]);
    for (const b of F.camp.bandits) expect(at(b.id)).toEqual(['bandit', F.group, ...b.at]);
    expect(at(F.camp.archer.id)).toEqual(['archer', F.group, ...(keepersOn() ? SUMMER_KEEPERS.archer.at : F.camp.archer.at)]);
    expect(l.pickups?.filter((p) => p.id === F.cache.id).map((p) => [p.pos.x, p.pos.z])).toEqual([[...F.cache.at]]);
    expect(l.solids.filter((s) => s.tag === 'rice-rack')).toEqual([]);
  }, 120_000);

  for (const row of rows) it(row.name, async () => {
    const from = Number(ENV.VF_SEED ?? 1);
    const rs: Attempt[] = [];
    for (let k = 0; k < Number(ENV.VF_N ?? row.n); k++) {
      rs.push(play(row, from + k, ENV.VF_TRACE === '1'));
      await new Promise((done) => setTimeout(done, 0)); // (vitest's worker must answer its master now and then: a row runs for minutes)
    }
    const out = lines(row, rs);
    console.log(out.join('\n'));
    const bad = misses(row, rs);
    expect(bad, `${bad.join('; ')}\n${out[0]}`).toEqual([]);
  }, row === SHORT ? 120_000 : 5 * HOUR);
});
