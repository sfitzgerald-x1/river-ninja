// "In his picture" sees through an open-work rail by default (the Lead, 24 Dec). The battle's runner asks it for every fodder enemy
// (`setFodderView`): an archer behind her own rail was out of his picture by that reckoning, and opened no warning.
import { describe, expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { arena, archerSpawn, at, flatLevel, solid } from '../archer/testkit';
import { inPicture } from './perception';

const seenBehind = (barrier: Solid) => {
  const deck = solid(box3(-4, 0, -4, 4, 3, 2), 'wood', { tag: 'cherry-walk' });
  const w = arena([archerSpawn(9701, at(0, 3, 0.2), 0)], at(0, 0, 6.2), { level: flatLevel([deck, barrier]), player: 'stub' });
  w.run(0.05);
  const a = w.archers[0], pt = at(a.pos.x, a.pos.y + 0.9, a.pos.z);
  const look = (yaw: number, skip?: (s: Solid) => boolean) => {
    (w.player as { yaw: number }).yaw = yaw;
    return skip ? inPicture(w.ctx(), pt, 1, skip) : inPicture(w.ctx(), pt);
  };
  return { facing: look(Math.PI), away: look(0), bare: look(Math.PI, () => false) };
};

describe('inPicture and open rails', () => {
  it('an archer behind her own open rail is in his picture when he faces her, by default; the bare line still says no', () => {
    const r = seenBehind(solid(box3(-4, 3, 1.8, 4, 3.95, 2.0), 'wood', { tag: 'cherry-walk-rail' }));
    expect(r).toEqual({ facing: true, away: false, bare: false });
  });
  it('a thick post or a stone parapet between them hides her as ever', () => {
    expect(seenBehind(solid(box3(-0.4, 3, 1.2, 0.4, 5.0, 2.0), 'wood', { tag: 'cherry-walk-pier' })).facing).toBe(false);
    expect(seenBehind(solid(box3(-4, 3, 1.4, 4, 4.0, 2.0), 'stone', { tag: 'fort-parapet' })).facing).toBe(false);
  });
});
