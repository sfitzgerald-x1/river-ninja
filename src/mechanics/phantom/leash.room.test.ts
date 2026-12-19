// THE GROUND-LEAP FALLBACK keeps the strike spacing SHARED across ambush groups (the boss reviewer's room, kept as written:
// a closed room 4.2–6.2 m wide with no valid portal point, one ambusher of each of two groups beside the player, both
// woken by ONE real light attack — 48 trials). Both groups strike, and no two strikes of any ambush phantoms land within
// PHANTOM_AI.strikeSpacing, whichever path (portal or ground leap) they take.
import { expect, it } from 'vitest';
import { scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { PHANTOM_AI } from './phantom';
import { at, flatLevel, setupReal, solid, spawn } from './testkit';
const room = (h: number) => [solid(box3(-h - 0.5, 0, -h - 0.5, h + 0.5, 4, -h)), solid(box3(-h - 0.5, 0, h, h + 0.5, 4, h + 0.5)), solid(box3(-h - 0.5, 0, -h, -h, 4, h)), solid(box3(h, 0, -h, h + 0.5, 4, h)), solid(box3(-h - 0.5, 4, -h - 0.5, h + 0.5, 4.4, h + 0.5), 'wood')];
const ph = (id: number, x: number, z: number) => spawn(id, at(x, 0, z), Math.PI, 'phantom', { groupId: id, ambush: { at: at(0, 0, id === 10 ? -15 : 15), radius: 4 } });
function trial(h: number, x: number, z: number) {
  const w = setupReal([ph(10, -x, z), ph(20, x, z)], at(0, 0, 0), flatLevel(room(h)));
  w.run(0.1);
  w.step(scriptedInput(['attack'], ['attack'], [], 0));
  w.run(12);
  const sw = w.events('swipe', (p) => p.ownerId === 10 || p.ownerId === 20).map((e) => ({ t: e.time, id: e.p.ownerId as number }));
  const gaps = sw.slice(1).map((b, i) => b.t - sw[i].t);
  return { cues: w.events('ambush').length, owners: new Set(sw.map((s) => s.id)), minGap: gaps.length ? Math.min(...gaps) : Infinity };
}
it('the reviewer\'s room: one light attack wakes two groups with no valid portal — both strike, never within 0.25 s of each other (48 trials)', () => {
  const rows = [];
  for (const h of [2.1, 2.5, 2.75, 3.1]) for (const x of [0.52, 0.7, 1, 1.35]) for (const z of [1.3, 1.6, 1.85]) rows.push(trial(h, x, z));
  const two = rows.filter((r) => r.cues >= 2);
  const minGap = Math.min(...two.map((r) => r.minGap));
  console.log('[room] trials', rows.length, 'both woke', two.length, 'both struck', two.filter((r) => r.owners.size === 2).length, 'min gap between strikes', minGap.toFixed(3));
  expect(rows).toHaveLength(48);
  expect(two.length).toBeGreaterThan(0);
  for (const r of two) {
    expect(r.owners.size).toBe(2); // both groups strike
    expect(r.minGap).toBeGreaterThanOrEqual(PHANTOM_AI.strikeSpacing - 1e-9);
  }
}, 600_000);
