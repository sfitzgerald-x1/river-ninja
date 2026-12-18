// The shrine-bell seam (PlayerActor.grantAbility / clearAbilities / restore): the game's calls reach the REAL combat
// kit — before this, the real Player implemented none of them and every bell silently did nothing.
import { describe, expect, it } from 'vitest';
import type { Action, AbilityId } from '../../core/contract';
import { createCombatKit } from '../combat/kit';
import { COMBAT } from '../shared/tuning';
import { createPlayer } from './index';
import { flatLevel } from './kickkit';
import { inp, rig } from './testkit';

const KEY: Record<AbilityId, Action> = { berserk: 'ability1', fire: 'ability2', phase: 'ability3' };
const view = (r: ReturnType<typeof rig>, id: AbilityId) => r.p.hud().abilities?.find((a) => a.id === id);

describe('the shrine bell reaches the real combat kit', () => {
  for (const id of ['berserk', 'fire', 'phase'] as AbilityId[])
    it(`grantAbility('${id}'): the HUD shows it unlocked with full charges, and its key USES it (one abilityUsed)`, () => {
      const kit = createCombatKit();
      const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: kit.combat, level: flatLevel([]) });
      expect(view(r, id)?.unlocked).toBe(false);
      r.p.grantAbility(id);
      const v = view(r, id)!;
      expect(v.unlocked).toBe(true);
      if (v.chargesMax !== undefined) expect(v.charges).toBe(v.chargesMax);
      else expect(v.cooldown).toBe(0);
      const before = r.events('abilityUsed').length;
      r.step({ yaw: 0, down: [KEY[id]], pressed: [KEY[id]] });
      r.run(20, { yaw: 0 });
      const used = r.events('abilityUsed').slice(before);
      expect(used.map((e) => e.id)).toEqual([id]);
    });
  it('clearAbilities locks them again', () => {
    const kit = createCombatKit();
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: kit.combat, level: flatLevel([]) });
    for (const id of ['berserk', 'fire', 'phase'] as AbilityId[]) r.p.grantAbility(id);
    r.p.clearAbilities();
    for (const id of ['berserk', 'fire', 'phase'] as AbilityId[]) expect(view(r, id)?.unlocked).toBe(false);
    const before = r.events('abilityUsed').length;
    r.step({ yaw: 0, down: ['ability2'], pressed: ['ability2'] });
    r.run(10, { yaw: 0 });
    expect(r.events('abilityUsed').length).toBe(before);
  });
  it('restore: from 1 pip to full HP, shurikens and fire charges refilled; nothing emitted', () => {
    const kit = createCombatKit();
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: kit.combat, level: flatLevel([]) });
    r.p.grantAbility('fire');
    r.step({ yaw: 0, down: ['ability2'], pressed: ['ability2'] });
    r.run(30, { yaw: 0 });
    r.step({ yaw: 0, down: ['throw'], pressed: ['throw'] });
    r.run(30, { yaw: 0 });
    expect(view(r, 'fire')!.charges!).toBeLessThan(view(r, 'fire')!.chargesMax!);
    expect(r.p.hud().shuriken).toBeLessThan(COMBAT.shurikenMax);
    (r.p as unknown as { health: { hp: number } }).health.hp = 1;
    const events = r.log.length;
    r.p.restore(r.sim.context(inp({}), 1 / 60));
    expect(r.p.hud().hp).toBe(r.p.hud().maxHp);
    expect(r.p.hud().shuriken).toBe(COMBAT.shurikenMax);
    expect(view(r, 'fire')!.charges).toBe(view(r, 'fire')!.chargesMax);
    expect(r.log.length).toBe(events);
  });
  it('restore while DEAD changes nothing (only respawn brings him back); during the spawn-in he is restored', () => {
    const kit = createCombatKit();
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: kit.combat, level: flatLevel([]) });
    const ctx = () => r.sim.context(inp({}), 1 / 60);
    r.p.receiveHit({ attackerId: 77, kind: 'enemySlash', damage: 99, knockback: { x: 0, y: 0, z: 0 }, pos: { ...r.p.pos }, heavy: true } as never, ctx());
    expect(r.p.alive()).toBe(false);
    r.p.restore(ctx());
    expect(r.p.alive()).toBe(false);
    expect(r.p.hud().hp).toBe(0);
    // a respawn with a spawn-in: alive while spawning → restored
    r.p.respawn({ x: 0, y: 0, z: 0 }, ctx());
    r.p.bindEvents?.(r.sim.events);
    r.sim.events.emit('playerSpawn', { pos: { x: 0, y: 0, z: 0 }, yaw: 0, reason: 'respawn', duration: 0.5 } as never);
    r.step({});
    expect((r.p as unknown as { spawning: boolean }).spawning).toBe(true);
    (r.p as unknown as { health: { hp: number } }).health.hp = 1;
    r.p.restore(ctx());
    expect(r.p.hud().hp).toBe(r.p.hud().maxHp);
  });
  it('a combat module WITHOUT those methods is tolerated (no throw; HP still restored)', () => {
    const p = createPlayer({ spawn: { x: 0, y: 0, z: 0 }, yaw: 0 });
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([]) });
    expect(() => {
      p.grantAbility('fire');
      p.clearAbilities();
    }).not.toThrow();
    (r.p as unknown as { health: { hp: number } }).health.hp = 1;
    expect(() => r.p.restore(r.sim.context(inp({}), 1 / 60))).not.toThrow();
    expect(r.p.hud().hp).toBe(r.p.hud().maxHp);
  });
});
