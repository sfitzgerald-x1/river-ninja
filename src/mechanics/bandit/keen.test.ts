import { describe, expect, it } from 'vitest';
import { box3 } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { STEALTH } from '../shared/tuning';
import { at, flatLevel, setup, setupReal, solid, spawn, zone } from './testkit';

const waiting = (keen = true, road = -21) => spawn(770, at(0, 0, 0), 0, {
  ambush: { at: at(0, 0, road), radius: 2, ...(keen ? { keen: true } : {}) },
});
function walkIn(d: number, deg = 0, opts: { dense?: boolean; wall?: boolean; road?: boolean; keen?: boolean; run?: boolean } = {}) {
  const a = deg * Math.PI / 180;
  const level = flatLevel(opts.wall ? [solid(box3(-3, 0, 1, 3, 4, 2))] : [], opts.dense ? [{ ...zone('thicket', box3(-20, -1, -20, 20, 6, 20)), dense: true }] : []);
  const w = setup([waiting(opts.keen, opts.road ? -d : undefined)], at(d * Math.sin(a), 0, d * Math.cos(a)), level);
  w.player.stealth = () => ({ sneaking: !opts.run, hidden: !!opts.dense, hiddenRange: STEALTH.dense.seenSneak, noiseRadius: opts.run ? STEALTH.dense.noiseRun : 0 });
  w.step();
  return w.events('ambush').map(e => e.p.duration);
}

describe('keen bamboo sentries', () => {
  it('see to 12 m within ±105°, including one already found, but not through a wall', () => {
    expect(walkIn(11.5)).toEqual([0.6]);
    expect(walkIn(12.5)).toEqual([]);
    for (const sign of [-1, 1]) {
      expect(walkIn(8, sign * 104)).toEqual([0.6]);
      expect(walkIn(8, sign * 106)).toEqual([]);
    }
    expect(walkIn(3, 0, { wall: true })).toEqual([]);
    expect(walkIn(2)).toEqual([0.6]);
    expect(walkIn(2, 180)).toEqual([]);
  });
  it('see a sneak in dense cover up to 4 m and still hear a runner behind them', () => {
    expect(walkIn(3.5, 0, { dense: true })).toEqual([0.6]);
    expect(walkIn(4.5, 0, { dense: true })).toEqual([]);
    expect(walkIn(4, 180, { dense: true, run: true })).toEqual([0.6]);
  });
  it('sneaking behind bypasses their road circle, not an ordinary ambush', () => {
    expect(walkIn(6, 180, { road: true })).toEqual([]);
    expect(walkIn(6, 180, { road: true, run: true })).toEqual([0.6]);
    expect(walkIn(6, 180, { road: true, keen: false })).toEqual([0.6]);
    expect(walkIn(6, 0, { keen: false })).toEqual([]);
  });
  it('after death, respawning in their sight but outside the road is not a new approach', () => {
    const w = setupReal([waiting()], at(0, 0, 11), flatLevel(), Math.PI, { autoRespawn: false });
    w.run(1);
    expect(w.events('ambush')).toHaveLength(1);
    const guard = w.bandits()[0];
    for (let i = 0; i < 120 && w.player.alive(); i++) {
      deliverHit(w.ctx(), w.player, makeHit(guard, w.player, { kind: 'enemySlash', damage: 99, knockback: 0 }));
      w.step();
    }
    expect(w.player.alive()).toBe(false);
    w.run(12);
    expect(guard.isLurking()).toBe(true);
    w.player.respawn(at(0, 0, 11), w.ctx());
    w.run(2);
    expect(w.events('ambush')).toHaveLength(1);
    Object.assign(w.player.pos, at(0, 0, 15));
    w.step();
    Object.assign(w.player.pos, at(0, 0, 11));
    w.step();
    expect(w.events('ambush')).toHaveLength(2);
  });
});
