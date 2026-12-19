// The bench in his REAL arena (the Lead: two other bosses' bench fixtures were easier places than their real arenas):
// the sunken shrine of buildAscent, his spawn and his phantoms as the level places them (their own ids), the real gate
// controller, the player's start from the shrine's fort record. The bots must read HIM by his actual id.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { roninFight, shrineArena } from './bots';
import { RONIN_ID } from './testkit';

describe('the Ronin bench in the real sunken shrine (shrineArena)', () => {
  it('finds him and his three phantoms by the level’s ids, starts inside the gate, and the bot reads and answers him', { timeout: 120_000 }, () => {
    const a = shrineArena(1);
    let level: Level | null = null;
    let ids: { ronin: number; phantoms: number[]; start: { x: number; z: number } } | null = null;
    const f = roninFight('decent', 1, {
      ...a,
      level: () => (level = a.level()),
      abilities: true,
      maxTime: 20,
      onSetup: (w) => (ids = { ronin: w.ronin.id, phantoms: w.phantoms.map((p) => p.id), start: { x: w.player.pos.x, z: w.player.pos.z } }),
    });
    const L = level as unknown as Level;
    const boss = L.spawns.enemies.find((e) => e.boss === 'hollowRonin')!;
    const fort = L.forts!.find((x) => x.id === boss.fortId)!;
    expect(ids!.ronin).toBe(boss.id);
    expect(ids!.ronin).not.toBe(RONIN_ID);
    expect(ids!.phantoms).toEqual(L.spawns.enemies.filter((e) => e.class === 'phantom' && e.groupId === boss.groupId).map((e) => e.id));
    expect(ids!.phantoms.length).toBe(3);
    // inside the shrine, just past its gate
    expect(ids!.start.x).toBeGreaterThan(fort.courtyard.min.x);
    expect(ids!.start.x).toBeLessThan(fort.courtyard.max.x);
    expect(ids!.start.z).toBeGreaterThan(fort.gate!.max.z);
    expect(ids!.start.z).toBeLessThan(fort.gate!.max.z + 6);
    // the bot reads him: it presses its abilities at him and starts punishes on his openings
    expect(f.uses.fire ?? 0).toBeGreaterThan(0);
    expect(f.punishStarts.length).toBeGreaterThan(0);
  });
});
