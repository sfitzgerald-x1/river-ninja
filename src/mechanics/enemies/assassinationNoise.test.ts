import { describe, expect, it } from 'vitest';
import { FIXED_DT, type Actor } from '../../core/contract';
import { box3 } from '../../core/math';
import { setBattleAsleep, setStandsBy } from '../shared/battle';
import { deliverHit, makeHit } from '../shared/damage';
import type { EnemyActor } from '../shared/enemy';
import { findAssassinationTarget, investigatingAssassination } from '../shared/perception';
import { at, flatLevel, setup, solid, spawn } from '../bandit/testkit';

const away = at(0, 0, -35);
const pair = (d = 3, level = flatLevel()) => setup([spawn(90, at(0, 0, 0), 0), spawn(91, at(0, 0, d), 0, { groupId: 2 })], away, level);
function kill(w: ReturnType<typeof setup>, target: Actor = w.enemies[0]) {
  expect(deliverHit(w.ctx(), target, makeHit(w.player, target, { kind: 'assassination', damage: 999, knockback: 0 })).killed).toBe(true);
}

describe('a nearby assassination is one slight noise', () => {
  it('across groups: turns to the body 3 m behind him without a call, investigates, then forgets', () => {
    const w = pair(), mate = w.enemies[1];
    kill(w);
    expect(mate.awareness()).toBe('suspicious');
    while (w.sim.time < 2 && Math.cos(mate.yaw) > -0.985) w.step();
    console.log(`3 m: within 10° of victim after ${Math.round(w.sim.time / FIXED_DT)} steps (${w.sim.time.toFixed(3)} s)`);
    expect(Math.cos(mate.yaw)).toBeLessThan(-0.985);
    w.run(2);
    expect(mate.pos.z).toBeLessThan(2);
    w.run(14);
    expect(mate.awareness()).toBe('unaware');
    expect(w.events('awareness', e => e.level === 'alert')).toHaveLength(0);
    (mate as EnemyActor).notice(w.ctx(), mate.pos, 'noise');
    expect(mate.awareness()).toBe('suspicious');
    w.player.sneaking = true;
    Object.assign(w.player.pos, { x: mate.pos.x - Math.sin(mate.yaw), z: mate.pos.z - Math.cos(mate.yaw) });
    expect(findAssassinationTarget(w.ctx(), w.player)?.target).toBe(mate);
  });
  it('red, bandit and lurkers investigate then offer an opening again; no inherited episode', () => {
    for (const cls of ['blade', 'bandit'] as const) for (const lurking of [false, true]) {
      const ambush = lurking ? { at: at(14, 0, 14), radius: 2 } : undefined;
      // Use a different squad: actually finding a squad-mate's corpse raises its own alarm.
      const w = setup([spawn(90, at(0, 0, 0), 0), spawn(91, at(0, 0, 3), 0, { ambush, groupId: 2 }, cls)], away);
      const mate = w.enemies[1];
      kill(w);
      expect(investigatingAssassination(mate)).toBe(true);
      const fresh = pair();
      (fresh.enemies[1] as EnemyActor).notice(fresh.ctx(), away, 'noise');
      expect(investigatingAssassination(fresh.enemies[1])).toBe(false);
      while (w.sim.time < 3 && Math.cos(mate.yaw) > -0.985) w.step();
      const face = w.sim.time;
      expect(Math.cos(mate.yaw)).toBeLessThan(-0.985);
      while (w.sim.time < 25 && mate.awareness() === 'suspicious') w.step();
      console.log(`3 m ${cls} lurking=${lurking}: facing ${face.toFixed(3)} s; calm ${w.sim.time.toFixed(3)} s`);
      expect(mate.awareness()).toBe('unaware');
      w.player.sneaking = true;
      Object.assign(w.player.pos, { x: mate.pos.x - Math.sin(mate.yaw), z: mate.pos.z - Math.cos(mate.yaw) });
      expect(mate.canBeAssassinatedBy?.(w.player)).toBe(true);
    }
  });
  it('loses the episode on actual sight and does not offer a kill on the alerted man', () => {
    const w = pair(), mate = w.enemies[1];
    kill(w);
    Object.assign(w.player.pos, at(0, 0, -1));
    while (w.sim.time < 4 && mate.awareness() !== 'alert') w.step();
    expect(mate.awareness()).toBe('alert');
    expect(investigatingAssassination(mate)).toBe(false);
    w.player.sneaking = true;
    Object.assign(w.player.pos, { x: mate.pos.x - Math.sin(mate.yaw), z: mate.pos.z - Math.cos(mate.yaw) });
    expect(mate.canBeAssassinatedBy?.(w.player)).toBe(false);
  });
  it('denies the opening and prompt for this suspicion only; Phase still works', () => {
    const w = pair(), mate = w.enemies[1];
    w.player.sneaking = true;
    Object.assign(w.player.pos, at(0, 0, 2));
    expect(findAssassinationTarget(w.ctx(), w.player)?.target).toBe(mate);
    kill(w);
    expect(mate.canBeAssassinatedBy?.(w.player)).toBe(false);
    expect(findAssassinationTarget(w.ctx(), w.player)).toBeNull();
    w.player.stealth = () => ({ phased: true, sneaking: false, hidden: true, noiseRadius: 0 });
    expect(findAssassinationTarget(w.ctx(), w.player)?.target).toBe(mate);
  });
  it('5 m inclusive in three dimensions; no noise at 6 m, through a wall or across a floor', () => {
    const floor = flatLevel([solid(box3(-4, 2, -4, 4, 2.5, 4))]);
    const above = setup([spawn(90, at(0, 0, 0), 0), spawn(91, at(0, 2.5, 0), 0)], away, floor);
    const wall = pair(3, flatLevel([solid(box3(-2, 0, 1, 2, 3, 2))]));
    const higher = pair(4.9);
    higher.enemies[1].pos.y = 2;
    for (const w of [above, wall, higher, pair(6)]) {
      kill(w);
      expect(w.enemies[1].awareness()).toBe('unaware');
    }
    const w = pair(5);
    kill(w);
    expect(w.enemies[1].awareness()).toBe('suspicious');
  });
  it('only the nearby lurker rises, no group spring, even when the victim was lying in wait', () => {
    for (const cls of ['blade', 'bandit'] as const) {
      const ambush = { at: at(14, 0, 14), radius: 2 };
      const w = setup([0, 3, 6].map((z, i) => spawn(90 + i, at(0, 0, z), 0, { ambush }, cls)), away);
      kill(w);
      expect(w.enemies.slice(1).map(a => a.awareness())).toEqual(['suspicious', 'unaware']);
      w.run(2);
      expect(w.enemies[1].pos.z).toBeLessThan(3);
      expect(w.enemies[2].awareness()).toBe('unaware');
      expect(w.events('ambush')).toHaveLength(0);
    }
  });
  it('sleeping, beyond a battle edge, standing by or already alert: no new awareness', () => {
    for (const mode of ['sleep', 'edge', 'stand', 'alert']) {
      const level = flatLevel();
      if (mode !== 'alert') level.battles = [{ groupId: 2, gap: 0.4, ground: [box3(-5, 0, mode === 'edge' ? 2 : -5, 5, 0, 5)] }];
      const w = pair(3, level), mate = w.enemies[1];
      if (mode === 'sleep') setBattleAsleep(w.sim.physics, 2, true);
      if (mode === 'stand') setStandsBy(w.sim.physics, 91, true);
      if (mode === 'alert') (mate as EnemyActor).notice(w.ctx(), away, 'group');
      const initial = mate.awareness();
      kill(w);
      expect(mate.awareness(), mode).toBe(initial);
    }
  });
});
