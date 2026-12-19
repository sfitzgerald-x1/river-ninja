import { describe, expect, it } from 'vitest';
import type { AbilityId, GameEvents, Level, SimContext } from '../core/contract';
import { EventBus } from '../core/events';
import { BELL_RADIUS, ShrineBells, restoreBells, type BellPlayer } from './shrines';

const box = { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } };
function fort(id: number, shrine?: { x: number; y: number; z: number }) {
  return { id, name: `f${id}`, bounds: box, courtyard: box, entrances: [], bossSpawnId: id, shrine };
}
const level = (forts: ReturnType<typeof fort>[]) => ({ forts }) as unknown as Level;

function player(x = 0, z = 0) {
  const granted: AbilityId[] = [];
  let restores = 0;
  let alive = true;
  const p = {
    id: 1,
    pos: { x, y: 0, z },
    alive: () => alive,
    grantAbility: (id: AbilityId) => granted.push(id),
    restore: () => void restores++,
  } as unknown as BellPlayer;
  return { p, granted, restores: () => restores, kill: () => (alive = false) };
}
const ctx = () => ({}) as SimContext;

function setup() {
  const bus = new EventBus<GameEvents>();
  const unlocked: GameEvents['abilityUnlocked'][] = [];
  bus.on('abilityUnlocked', (e) => unlocked.push(e));
  const lv = level([fort(1, { x: 10, y: 0, z: 0 }), fort(2, { x: 20, y: 0, z: 0 }), fort(3, { x: 30, y: 0, z: 0 }), fort(4)]);
  return { bus, unlocked, bells: new ShrineBells(lv, bus) };
}

describe('ShrineBells (an ability per mini-boss)', () => {
  it('a bell is silent until its boss falls, then rings once on touch: grant + full restore + abilityUnlocked', () => {
    const { bus, unlocked, bells } = setup();
    const pl = player(10, 0);
    expect(bells.step(pl.p, ctx)).toBeNull(); // boss alive: touching the spot does nothing
    bus.emit('bossDefeated', { enemyId: 9, fortId: 1, boss: 'banditKing' });
    expect(bells.step(pl.p, ctx)).toBe('berserk');
    expect(pl.granted).toEqual(['berserk']);
    expect(pl.restores()).toBe(1);
    expect(unlocked).toEqual([{ id: 'berserk', pos: { x: 10, y: 0, z: 0 } }]);
    expect(bells.step(pl.p, ctx)).toBeNull(); // once only
    expect(unlocked.length).toBe(1);
  });

  it('needs the player within the bell radius, alive', () => {
    const { bus, bells } = setup();
    bus.emit('bossDefeated', { enemyId: 9, fortId: 2, boss: 'dragonEmpress' });
    const far = player(20 + BELL_RADIUS + 0.1, 0);
    expect(bells.step(far.p, ctx)).toBeNull();
    const dead = player(20, 0);
    dead.kill();
    expect(bells.step(dead.p, ctx)).toBeNull();
    const near = player(20 + BELL_RADIUS - 0.1, 0);
    expect(bells.step(near.p, ctx)).toBe('fire');
  });

  it('maps bosses to the user’s abilities; the Shogun and forts without a shrine have no bell', () => {
    const { bus, bells } = setup();
    bus.emit('bossDefeated', { enemyId: 9, fortId: 3, boss: 'hollowRonin' });
    bus.emit('bossDefeated', { enemyId: 9, fortId: 4, boss: 'shogun' });
    expect(bells.state().map((b) => [b.fortId, b.ability, b.armed])).toEqual([
      [1, 'berserk', false],
      [2, 'fire', false],
      [3, 'phase', true],
    ]);
    expect(bells.step(player(30, 0).p, ctx)).toBe('phase');
  });

  it('a practice start grants the skipped bosses’ abilities without ringing their bells', () => {
    const { bus, unlocked, bells } = setup();
    const pl = player(10, 0);
    bells.skip(2, pl.p);
    expect(pl.granted).toEqual(['berserk', 'fire']);
    bus.emit('bossDefeated', { enemyId: 9, fortId: 1, boss: 'banditKing' }); // behind the start: ignored
    expect(bells.step(pl.p, ctx)).toBeNull();
    expect(unlocked.length).toBe(0);
    bells.skip(99, pl.p); // clamped; already-granted bells are not granted twice
    expect(pl.granted).toEqual(['berserk', 'fire', 'phase']);
  });
});

describe('restoreBells (a restored run shows its earned bells)', () => {
  it('calls restoreBell for each beaten fort with a bell: revealed or rung; never the Shogun, never unbeaten forts', () => {
    const lv = level([fort(1, { x: 0, y: 0, z: 0 }), fort(2, { x: 9, y: 0, z: 0 }), fort(3, { x: 20, y: 0, z: 0 }), fort(4, { x: 30, y: 0, z: 0 }), fort(5)]);
    const calls: [number, boolean][] = [];
    const world = { restoreBell: (id: number, rung: boolean) => void calls.push([id, rung]) };
    const beaten = [
      { fortId: 1, boss: 'banditKing' as const }, // beaten, bell rung
      { fortId: 2, boss: 'dragonEmpress' as const }, // beaten, bell not rung yet
      { fortId: 4, boss: 'shogun' as const }, // no bell for the Shogun
      { fortId: 5 }, // no Fort.shrine
    ];
    const out = restoreBells(world, lv, beaten, [1]);
    expect(calls).toEqual([[1, true], [2, false]]);
    expect(out).toEqual([{ fortId: 1, rung: true }, { fortId: 2, rung: false }]);
    expect(restoreBells({}, lv, beaten, [1])).toHaveLength(2); // a renderer without the hook: harmless
  });
});
