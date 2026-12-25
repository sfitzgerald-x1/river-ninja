// The sleeper against his twin who never sleeps: at every look both must judge by the same place.
import { expect, it } from 'vitest';
import { Rng, type Vec3 } from '../../core/math';
import { LastLook } from './lastLook';

const DT = 1 / 60;
/** Steps as letters: L awake, looks; A awake without a look (stunned); Z asleep, not updated; N may sleep but is near, and looks; U looks
 *  without having been asked whether he sleeps. Small: the
 *  player is dead on that step, and nobody looks. The place he is judged by at each look, for the sleeper and for the twin. */
function play(steps: string, forget = false): [string, string][] {
  const l = new LastLook(), out: [string, string][] = [];
  let own: Vec3 | null = null, twin: Vec3 | null = null;
  [...steps].forEach((c, k) => {
    const at = { x: k + 1, y: 0, z: 0 }, alive = c === c.toUpperCase(), s = c.toUpperCase();
    if (s !== 'U') l.asked(k * DT, s === 'Z' || s === 'N', alive ? at : null);
    if (alive && (s === 'L' || s === 'N' || s === 'U')) {
      const was: Vec3 | null = (forget ? (l.look(k * DT), null) : l.look(k * DT)) ?? own;
      out.push([`${was?.x}`, `${twin?.x}`]);
      own = { ...at };
    }
    if (alive && s !== 'A') twin = { ...at };
  });
  return out;
}

it.each(['LL', 'LAAAAL', 'LNNNL', 'LZL', 'LZZZZL', 'LZZLL', 'LNNZN', 'LZAAL', 'ZL', 'NZZNN', 'LnnL', 'LzzL', 'LZzzL', 'LzZL', 'LZLzL', 'LZLnA', 'LZZANL', 'LZU', 'LZZUU', 'LNU', 'UZzU'])('%s: judged by the same place as the twin', (steps) => {
  for (const [sleeper, twin] of play(steps)) expect(sleeper).toBe(twin);
});
it('5,000 made-up lives of 40 steps; and it does tell: without the noted place many differ', () => {
  const rng = new Rng(5), all = 'LLAZZZZNNUlzznau';
  let looks = 0, wrong = 0;
  for (let i = 0; i < 5000; i++) {
    const steps = Array.from({ length: 40 }, () => all[Math.floor(rng.next() * all.length)]).join('');
    for (const [sleeper, twin] of play(steps)) if (++looks && sleeper !== twin) expect(sleeper, steps).toBe(twin);
    wrong += play(steps, true).filter(([a, b]) => a !== b).length;
  }
  expect(looks).toBeGreaterThan(40_000);
  expect(wrong).toBeGreaterThan(5_000);
});
it('two questions in one step are one, and the place handed over is a copy', () => {
  const l = new LastLook(), at = { x: 1, y: 0, z: 0 };
  l.look(0);
  l.asked(DT, true, at);
  l.asked(DT, true, at);
  at.x = 9;
  l.asked(2 * DT, false, at);
  expect(l.look(2 * DT)).toEqual({ x: 1, y: 0, z: 0 });
  expect(l.look(3 * DT)).toBeNull();
});
