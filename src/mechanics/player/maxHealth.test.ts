// KILL-EARNED HEART PIPS (the Lead's pick; the user: start with 4, +1 at 10 / 25 / 60 kills, up to 7): the player's maximum
// health comes from the `maxHp` option (default PLAYER.maxHp, unchanged for every existing test, bench and bot) and then
// follows GameEvents.maxHealthUp — the event's value is the truth; `gained` heals the new pip (not when dead).
import { describe, expect, it, onTestFinished } from 'vitest';
import type { Level, Zone } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { PLAYER, REWARD } from '../shared/tuning';
import { HEALTH_RULES } from './player';
import { inp, rig } from './testkit';

/** A long flat road (y 0) along +z with nobody on it (regen is not suppressed), a kill volume from z 82.6 to 90. */
const road = (l: Level) => {
  l.terrain = terrainFromFn(-40, -20, 1, 81, 141, () => 0);
  l.rivers = [];
  l.zones = [{ id: 701, kind: 'killVolume', box: box3(-40, -2, 82.6, 40, 3, 90) } as Zone];
  l.solids = [];
  l.checkpoints = [{ id: 1, pos: { x: 0, y: 0, z: 2 } }];
  l.bounds = box3(-60, -30, -30, 60, 60, 140);
  l.spawns.enemies = [];
  l.forts = [];
  l.decor = [];
};
const up = (r: ReturnType<typeof rig>, maxHp: number, gained: boolean) => r.sim.events.emit('maxHealthUp', { maxHp, kills: 0, nextAt: null, prevAt: 0, gained });

describe('max health follows the maxHp option and GameEvents.maxHealthUp', () => {
  it('default construction is PLAYER.maxHp, as on main', () => {
    const r = rig({ x: 0, y: 0, z: 10 }, { level: road });
    expect(PLAYER.maxHp).toBe(5);
    expect([r.p.health.hp, r.p.maxHp(), r.p.view().maxHp]).toEqual([5, 5, 5]);
  });
  it('with the option 4: starts at 4 / 4 and the view reports it', () => {
    const r = rig({ x: 0, y: 0, z: 10 }, { level: road, maxHp: PLAYER.hearts.start });
    expect([r.p.health.hp, r.p.maxHp(), r.p.view().maxHp]).toEqual([4, 4, 4]);
  });
  it('a threshold (gained: true) to 5 at 2 hp heals the new pip → 3 / 5', () => {
    const r = rig({ x: 0, y: 0, z: 10 }, { level: road, maxHp: 4 });
    r.p.health.hp = 2;
    up(r, 5, true); r.step();
    expect([r.p.health.hp, r.p.maxHp(), r.p.view().maxHp]).toEqual([3, 5, 5]);
  });
  it('gained: true at full HP heals to the new max, never above it', () => {
    const r = rig({ x: 0, y: 0, z: 10 }, { level: road, maxHp: 4 });
    up(r, 5, true); r.step();
    expect([r.p.health.hp, r.p.maxHp()]).toEqual([5, 5]);
  });
  it('gained: false (a restore) to 6 at 6 hp: the max only, no extra heal', () => {
    const r = rig({ x: 0, y: 0, z: 10 }, { level: road, maxHp: 4 });
    up(r, 6, false); r.p.health.hp = 6; up(r, 6, false); r.step();
    expect([r.p.health.hp, r.p.maxHp()]).toEqual([6, 6]);
    const r2 = rig({ x: 0, y: 0, z: 10 }, { level: road, maxHp: 4 });
    r2.p.health.hp = 3; up(r2, 6, false); r2.step();
    expect([r2.p.health.hp, r2.p.maxHp()], 'gained: false never heals').toEqual([3, 6]);
  });
  it('an event LOWERING the max (a reload) is the truth: HP is clamped to it', () => {
    const r = rig({ x: 0, y: 0, z: 10 }, { level: road, maxHp: 7 });
    up(r, 5, false); r.step();
    expect([r.p.health.hp, r.p.maxHp(), r.p.view().maxHp]).toEqual([5, 5, 5]);
  });
  it('a heal at the current max does nothing (finisher / cache / boss heal go through heal())', () => {
    const r = rig({ x: 0, y: 0, z: 10 }, { level: road, maxHp: 4 });
    expect(r.p.heal(2)).toBe(0);
    expect(r.p.health.hp).toBe(4);
    r.p.health.hp = 3;
    expect(r.p.heal(2)).toBe(1);
    expect(r.p.health.hp).toBe(4);
  });
  it('a dead player ignores the gained heal (the max still follows the event)', () => {
    const r = rig({ x: 0, y: 0, z: 10 }, { level: road, maxHp: 4 });
    r.p.health.damage(10);
    expect(r.p.alive()).toBe(false);
    up(r, 5, true);
    expect([r.p.health.hp, r.p.maxHp()]).toEqual([0, 5]);
  });
  for (const max of [4, 7]) {
    it(`hazard damage and regen at max ${max}`, () => {
      HEALTH_RULES.regenByWaiting = true; // (off in the game: REWARD.regenByWaiting)
      onTestFinished(() => { HEALTH_RULES.regenByWaiting = false; });
      const r = rig({ x: 0, y: 0, z: 10 }, { level: road, maxHp: max });
      r.run(10);
      // a kill volume: a pip and a return to safe ground
      r.p.teleport({ x: 0, y: 0, z: 85 }, r.sim.context(inp({}), 1 / 60));
      r.run(3);
      expect(r.p.health.hp, 'one hazard pip').toBe(max - PLAYER.hazardDamage);
      expect(r.p.pos.z, 'returned out of the volume').toBeLessThan(82.6);
      // regen: unhurt and unengaged for the delay, then one pip per interval, capped at the current max
      r.run(Math.round((REWARD.regen.delay + REWARD.regen.interval * PLAYER.hazardDamage + 1) * 60));
      expect(r.p.health.hp, 'regenerated back to the current max').toBe(max);
      r.run(Math.round((REWARD.regen.interval + 1) * 60));
      expect(r.p.health.hp, 'and not above it').toBe(max);
      expect(r.p.maxHp()).toBe(max);
    });
  }
});
