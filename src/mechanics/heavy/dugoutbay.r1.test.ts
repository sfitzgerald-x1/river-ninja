// THE BLUE KNIGHT's BAY, row 1: OUT WITH THE FIND. The decent player, 20 tries each: (a) in by the gap, to the find and out again; (b) from the find,
// the knight awake in the middle of the bay; (c) from the find, the knight awake and in the gap. The kit says how he plays (dugoutbay.testkit.ts).
// Out: his middle east of x -46, alive, the find taken, within 60 s. The find is no pickup in this checkout: within 1.2 m of it counts as taken.
import { describe, expect, it } from 'vitest';
import { PLAYER } from '../shared/tuning';
import { distXZ, Rng } from '../../core/math';
import { bay, begin, counts, D5, decent, FIND_SPOT, GAP, med, MIDDLE, nearFind, ON, say, show, type Stats, T, wayAt, type XZ } from './dugoutbay.testkit';

const TRIES = 20;
const LIMIT = 60;
const OUT_X = -46;

interface Try { seed: number; out: boolean; t: number; hearts: number; died: boolean; taken: boolean; past: string; at: string; s: Stats }

function run(from: XZ, knightAt: XZ | null, seed: number): Try {
  const { level, knight, ground } = bay();
  const place = new Rng(0x0ba1 + seed * 7919);
  const b = begin({ level, knight, ground, at: ground.near(from, place, 0.4), ...(knightAt ? { knightAt: ground.near(knightAt, place, 0.2), awake: true } : {}) });
  const bot = decent(b, new Rng(0x7e57 + seed * 977));
  let taken = false, out = false, past = 'never past him';
  let was = b.p.pos.x > b.h.pos.x;
  bot.goal = FIND_SPOT;
  while (b.t() < LIMIT && b.p.alive() && !out) {
    if (!taken && nearFind(b.p)) taken = true;
    // (on past x -46, to the maze's dead end)
    if (taken && bot.goal === FIND_SPOT) bot.goal = D5;
    b.step(bot.act());
    // HOW HE GOT PAST: the last time his middle passes the knight's on the way out
    const east = b.p.pos.x > b.h.pos.x;
    if (taken && east && !was) {
      const through = b.p.motor.mode === 'dodge' && distXZ(b.p.pos, b.h.pos) < 0.85;
      past = `${b.h.pos.x < GAP.x0 ? 'the knight in the bay' : 'the knight in the gap'}, ${through ? 'rolled through' : 'went round'}`;
    }
    was = east;
    out = taken && b.p.alive() && b.p.pos.x > OUT_X;
  }
  return { seed, out, t: b.t(), hearts: b.s.hearts, died: !b.p.alive(), taken, past, at: show(b.p.pos), s: b.s };
}

function row(name: string, what: string, from: XZ, knightAt: XZ | null): void {
  const rs = Array.from({ length: TRIES }, (_, i) => run(from, knightAt, i + 1));
  const out = rs.filter((r) => r.out), hearts = med(rs.map((r) => r.hearts));
  const how: Record<string, number> = {}, by: Record<string, number> = {};
  for (const r of out) how[r.past] = (how[r.past] ?? 0) + 1;
  for (const r of rs) for (const [k, v] of Object.entries(r.s.heartsBy)) by[k] = (by[k] ?? 0) + v;
  say(name, what);
  for (const r of rs)
    if (!r.out)
      say(name, `seed ${r.seed} NOT OUT: ${r.died ? 'died' : 'time up'} at ${r.t.toFixed(1)} s, ${r.at}, the find ${r.taken ? 'taken' : 'not taken'}, ${r.hearts} hearts lost, the knight lost ${r.s.lost.toFixed(0)}, began ${r.s.blows} blows, ${r.s.gap.toFixed(1)} s in the gap, ${r.past}${r.s.stuckPlayer.length ? `, STUCK at ${r.s.stuckPlayer.join(' ')}` : ''}${r.s.returned.length ? `, put back: ${r.s.returned.join(', ')}` : ''}`);
  say(name, `out ${out.length} of ${TRIES}, hearts ${hearts} at the median (of ${PLAYER.hearts.start}; each try: ${rs.map((r) => r.hearts).join(' ')}), ${rs.filter((r) => r.died).length} died, out after ${med(out.map((r) => r.t)).toFixed(1)} s, the knight lost ${med(rs.map((r) => r.s.lost)).toFixed(0)}, began ${med(rs.map((r) => r.s.blows))} blows, ${med(rs.map((r) => r.s.gap)).toFixed(1)} s in the gap (medians)`);
  say(name, `how those who came out got past him: ${counts(how)}; hearts lost to: ${counts(by)}; stuck ${rs.filter((r) => r.s.stuckPlayer.length).length}, put back ${rs.filter((r) => r.s.returned.length).length}`);
  // a row in which he never wakes or never strikes has tested nothing
  expect(rs.filter((r) => r.s.woke).length, 'tries in which the knight was awake').toBe(TRIES);
  expect(out.length, `${name}: out`).toBeGreaterThanOrEqual(16);
  expect(hearts, `${name}: hearts at the median`).toBeLessThanOrEqual(2);
}

describe.runIf(ON)('the blue knight’s bay, row 1: out with the find', () => {
  it('(a) in by the gap, to the find, and out', () => {
    say('r1', 'the find counts as taken when he is within 1.2 m of it (the game does not pick it up yet)');
    row('r1a', 'he starts before the gap, the knight asleep at his post', wayAt(-46.5), null);
  }, T);
  it('(b) from the find, the knight awake in the middle of the bay', () => {
    row('r1b', `he starts at the find, the knight awake at ${show(MIDDLE)}`, FIND_SPOT, MIDDLE);
  }, T);
  it('(c) from the find, the knight awake in the gap', () => {
    row('r1c', 'he starts at the find, the knight awake in the gap at x -51 ("in the bay": he had drawn him in first)', FIND_SPOT, { x: -51, z: 648 });
  }, T);
});
