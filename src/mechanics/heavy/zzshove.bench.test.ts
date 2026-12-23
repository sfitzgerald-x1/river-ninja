// BENCH, never merged: the heavy's shove before and after (0.4 s -> 0.6 s of warning). The same file on main, on step 1 (one place for its numbers:
// every line must be the same, fingerprint and all) and on step 2 (the longer warning). One heavy, the real player: the masher, the decent, the skilled.
import { describe, expect, it } from 'vitest';
import { fight, type BotKind } from './bots';

const FIGHTS = 40;
const med = (a: readonly number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2;
};
describe('the heavy\'s shove, 40 fights each', () => {
  for (const kind of ['spam', 'decent', 'skilled'] as BotKind[])
    it(kind, () => {
      const rs = Array.from({ length: FIGHTS }, (_, k) => fight(kind, k + 1, { maxTime: 90 }));
      rs.forEach((r, k) => console.log(`[shove] ${kind} seed ${k + 1}: ${r.won ? 'won' : r.died ? 'died' : 'unfinished'} at ${r.t.toFixed(2)} s, ${r.pipsLost} hearts lost, ${r.shoves} shoves, ${r.shoveHits} hit, his health ${r.heavyHp.toFixed(1)}, trace ${r.trace}`));
      const sum = (f: (r: (typeof rs)[0]) => number) => rs.reduce((n, r) => n + f(r), 0);
      console.log(`[shove] ${kind} SUM: won ${sum((r) => +r.won)}, died ${sum((r) => +r.died)} of ${FIGHTS}, hearts lost ${med(rs.map((r) => r.pipsLost))} at the median, ${(sum((r) => r.shoves) / FIGHTS).toFixed(2)} shoves a fight, ${sum((r) => r.shoveHits)} of ${sum((r) => r.shoves)} hit, ${sum((r) => +(r.shoves > 0))} fights with one`);
      if (kind === 'spam') expect(sum((r) => +!r.won), 'fights the masher does not win').toBeGreaterThanOrEqual(0.8 * FIGHTS);
      if (kind === 'spam') expect(sum((r) => r.shoves), 'shoves at all: else nothing was measured').toBeGreaterThan(FIGHTS);
    }, 2_700_000);
});
