// ROOM 3 — THE TALL HALL (Lead 10ca3350 / 0c7c086a):
// 16 x 24 m closed hall, 12 m ceiling, two 1.5 m-wide beams at y = 5 m, gallery at y = 8 m, 6 archers (3512–3517, group 543).
// Player stands on the floor for 20 s, then climbs onto a beam: those with a line shoot down, nobody leaves her deck,
// no two end within 2 m, and once he is up on her beam she can be cut.
import { describe, expect, it } from 'vitest';
import type { Battle, Level } from '../../core/contract';
import { box3, distXZ } from '../../core/math';
import { deliverHit, makeHit } from '../shared/damage';
import { arena, archerSpawn, at, flatLevel } from './testkit';

describe('Room 3 (Tall Hall): 6 archers on 1.5 m beams & 8 m gallery in a 16x24x12 m closed room (Lead 0c7c086a)', () => {
  it('floor 20 s then on beam: shoots down, nobody leaves her deck, minPair >= 2 m, and beam archer can be cut', { timeout: 60_000 }, () => {
    const solids: Level['solids'][number][] = [
      // Closed 16 x 24 x 12 m hall walls + 12 m ceiling
      { id: 35901, box: box3(-9, 0, -13, -8, 12, 13), material: 'stone', tag: 'wall' },
      { id: 35902, box: box3(8, 0, -13, 9, 12, 13), material: 'stone', tag: 'wall' },
      { id: 35903, box: box3(-9, 0, -13, 9, 12, -12), material: 'stone', tag: 'wall' },
      { id: 35904, box: box3(-9, 0, 12, 9, 12, 13), material: 'stone', tag: 'wall' },
      { id: 35905, box: box3(-9, 12, -13, 9, 13, 13), material: 'stone', tag: 'ceiling' },
      // Two 1.5 m-wide beams at y = 5 m
      { id: 35910, box: box3(-8, 4.4, -2.75, 8, 5.0, -1.25), material: 'wood', tag: 'beam' },
      { id: 35911, box: box3(-8, 4.4, 3.25, 8, 5.0, 4.75), material: 'wood', tag: 'beam' },
      // Gallery at y = 8 m along the north wall
      { id: 35912, box: box3(-8, 7.4, 9.0, 8, 8.0, 12.0), material: 'wood', tag: 'gallery' },
      // Two stone pillars on the floor (cover)
      { id: 35913, box: box3(-4.5, 0, -6.5, -3.3, 5.0, -5.3), material: 'stone', tag: 'pillar' },
      { id: 35914, box: box3(3.3, 0, 0.5, 4.5, 5.0, 1.7), material: 'stone', tag: 'pillar' },
    ];
    const roomBat: Battle = {
      groupId: 543,
      gap: 0.4,
      room: true,
      ground: [box3(-8, -1, -12, 8, 12, 12)],
    } as unknown as Battle;
    const L: Level = { ...flatLevel(solids), battles: [roomBat] };
    // 6 archers (3512–3517): 2 on beam 1 (5 m), 2 on beam 2 (5 m), 2 on gallery (8 m)
    const spawns = [
      archerSpawn(3512, at(-4.0, 5.0, -2.0), Math.PI, { groupId: 543, fodder: true }),
      archerSpawn(3513, at(4.0, 5.0, -2.0), Math.PI, { groupId: 543, fodder: true }),
      archerSpawn(3514, at(-4.0, 5.0, 4.0), Math.PI, { groupId: 543, fodder: true }),
      archerSpawn(3515, at(4.0, 5.0, 4.0), Math.PI, { groupId: 543, fodder: true }),
      archerSpawn(3516, at(-3.5, 8.0, 10.5), Math.PI, { groupId: 543, fodder: true }),
      archerSpawn(3517, at(3.5, 8.0, 10.5), Math.PI, { groupId: 543, fodder: true }),
    ];
    const startY = new Map(spawns.map((s) => [s.id, s.pos.y]));
    const w = arena(spawns, at(0, 0, -9), { level: L, player: 'stub' });

    w.run(0.1);
    w.alertAll();
    // Phase A: player on the floor for 20 s
    w.run(20.0, undefined, () => w.alertAll());

    const warnsFloor = w.events('enemyTelegraph').length;
    let minPair = Infinity;
    for (let i = 0; i < w.archers.length; i++) {
      const a = w.archers[i];
      expect(Math.abs(a.pos.y - startY.get(a.id)!), `archer ${a.id} stayed on her ${startY.get(a.id)} m deck`).toBeLessThanOrEqual(0.15);
      for (let j = i + 1; j < w.archers.length; j++) {
        minPair = Math.min(minPair, distXZ(a.pos, w.archers[j].pos));
      }
    }
    console.log(`[room3 tall-hall] floor20s: warns=${warnsFloor} minPair=${minPair.toFixed(2)}m heights=[${w.archers.map((a) => a.pos.y.toFixed(1)).join(',')}]`);
    expect(warnsFloor, 'archers with a line shot down from beams/gallery').toBeGreaterThan(0);
    expect(minPair, 'no two archers within 2 m').toBeGreaterThanOrEqual(2.0);

    // Phase B: player climbs onto beam 1 beside archer 3512 and cuts her
    const target = w.archers[0];
    w.player.pos.x = target.pos.x + 1.4;
    w.player.pos.y = target.pos.y;
    w.player.pos.z = target.pos.z;
    w.run(0.2, undefined, () => w.alertAll());
    const hpBefore = target.hp();
    const res = deliverHit(w.ctx(), target, makeHit(w.player, target, { kind: 'swipe', damage: 10, knockback: 0 }));
    expect(res.applied, 'archer on beam can be cut once player is up there').toBe(true);
    expect(target.hp(), 'beam archer took sword damage').toBeLessThan(hpBefore);
  });
});
