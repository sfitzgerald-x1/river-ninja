// DENSE GROWTH (the Mechanics Lead's ruling: archers on foot get the player's own limits in it). Every walk an archer chooses goes
// through moveTo, which asks the shared walkerSpeed: a run is held to MOVE.dense.run, a walk to MOVE.dense.walk, blended in over
// the first metres. A thicket without the flag changes nothing. Pushes and knockbacks are not walks and are not limited.
import { describe, expect, it } from 'vitest';
import type { Level, Zone } from '../../core/contract';
import { box3 } from '../../core/math';
import { denseDepth, DENSE_FULL_DEPTH } from '../shared/growth';
import { walkerSpeed } from '../shared/perception';
import { ARCHER, MOVE, NINJA } from '../shared/tuning';
import { arena, archerSpawn, at, flatLevel } from './testkit';

const thicket = (dense: boolean, x0 = -40, x1 = 40): Level =>
  flatLevel([], [{ id: 1, kind: 'thicket', box: box3(x0, -1, -40, x1, 8, 40), ...(dense ? { dense: true } : {}) } as Zone]);

/** The fastest the archer goes, and the fastest it goes over the limit for where it stands (its wanted speed `want`). */
function pace(level: Level, act: 'retreat' | 'investigate') {
  const w = arena([archerSpawn(10, at(0, 0, 0), 0)], act === 'retreat' ? at(0, 0, 4) : at(0, 0, 38), { level, player: 'stub' });
  const a = w.archers[0];
  const roles = new Set<string>();
  let top = 0;
  w.run(0.05);
  if (act === 'retreat') w.alertAll();
  else a.notice(w.ctx(), at(-14, 0, -8), 'noise');
  w.run(5, w.input(), () => {
    roles.add((a as unknown as { role: string }).role);
    top = Math.max(top, Math.hypot(a.vel.x, a.vel.z));
  });
  return { top, roles, a, w };
}

describe('an archer on foot in dense growth', () => {
  it('its retreat is held to the run limit there, and is its own speed in an ordinary thicket and in the open', () => {
    const dense = pace(thicket(true), 'retreat'), plain = pace(thicket(false), 'retreat'), open = pace(flatLevel(), 'retreat');
    for (const r of [dense, plain, open]) expect(r.roles.has('retreat')).toBe(true);
    console.log(`[dense] retreat: dense ${dense.top.toFixed(2)}, unflagged ${plain.top.toFixed(2)}, open ${open.top.toFixed(2)} m/s`);
    expect(dense.top).toBeLessThanOrEqual(MOVE.dense.run + 1e-6);
    expect(dense.top).toBeGreaterThan(MOVE.dense.run - 0.3);
    expect(open.top).toBeGreaterThan(ARCHER.chaseSpeed * 0.85);
    expect(plain.top).toBe(open.top);
  });
  it('its walk up to a noise is held to the walk limit there, and is its own speed without the flag', () => {
    const dense = pace(thicket(true), 'investigate'), plain = pace(thicket(false), 'investigate');
    for (const r of [dense, plain]) expect(r.roles.has('investigate')).toBe(true);
    console.log(`[dense] investigate: dense ${dense.top.toFixed(2)}, unflagged ${plain.top.toFixed(2)} m/s`);
    expect(dense.top).toBeLessThanOrEqual(MOVE.dense.walk + 1e-6);
    expect(dense.top).toBeGreaterThan(MOVE.dense.walk - 0.3);
    expect(plain.top).toBeGreaterThan(NINJA.investigateSpeed * 0.85);
  });
  it('the limit blends in from the edge: the speed asked for is the shared rule\'s at every depth, and clear ground returns it unchanged', () => {
    const w = arena([archerSpawn(10, at(0, 0, 0), 0)], at(0, 0, 30), { level: thicket(true, 0, 40), player: 'stub' });
    const a = w.archers[0] as unknown as { pos: { x: number; y: number; z: number }; moveTo(c: unknown, g: unknown, s: number, r: number): unknown; steer: { wish: { x: number; z: number } } };
    let last = Infinity;
    for (const x of [-2, 0.5, 1.25, 2, DENSE_FULL_DEPTH, 10]) {
      Object.assign(a.pos, { x, y: 0, z: 0 });
      const c = w.ctx();
      a.moveTo(c, at(x, 0, -20), ARCHER.chaseSpeed, 0.4);
      const asked = Math.hypot(a.steer.wish.x, a.steer.wish.z);
      expect(asked, `x ${x}, depth ${denseDepth(c, a.pos)}`).toBeCloseTo(walkerSpeed(c, a.pos, ARCHER.chaseSpeed), 6);
      expect(asked).toBeLessThanOrEqual(last + 1e-9);
      last = asked;
      if (x < 0) expect(asked).toBeCloseTo(ARCHER.chaseSpeed, 9);
    }
    expect(last).toBeCloseTo(MOVE.dense.run, 9);
  });
});
