// SUMMER FOLLOW-UP (Captain 98d8b7d9, Mechanics Lead e729706a):
// 1. Battle.canopies?: Box3[] — sorcerer neither hovers nor charges with his head inside a canopy box (passing below is fine).
// 2. Built-floor ringGround/warnRing everywhere (with stats.floorRings; narrow 1.5 m footholds skip ring and use the widened stall-warp).
// 3. Widened result-based 2s/4s stall-warp clock for EVERY sorcerer (stats.stallWarps, 0 on level ground).
import { describe, expect, it } from 'vitest';
import { scriptedInput } from '../../core/input';
import { box3, yawOf } from '../../core/math';
import { arena, at, flat, spawn } from './testkit';

describe('canopies, built-floor rings everywhere, and widened stall clocks (Lead e729706a)', { timeout: 90_000 }, () => {
  it('1. Battle.canopies: refuses to charge with head inside canopy, warps clear; passing below the leaves is allowed', () => {
    const G = 77;
    const canopy = box3(9, 3.5, -4, 17, 8.0, 4);
    const level = flat({ extra: { battles: [{ groupId: G, gap: 0.4, canopies: [canopy] }] } });
    const w = arena([spawn(3105, at(13, 0, 0), -Math.PI / 2, { groupId: G })], at(0, 0, 0), { level, maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    let chargedInCanopy = 0;
    let castOut = false;
    w.run(10, () => scriptedInput([], [], [], yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z })), () => {
      const inBox = s.pos.x >= canopy.min.x && s.pos.x <= canopy.max.x && s.pos.z >= canopy.min.z && s.pos.z <= canopy.max.z && s.pos.y + 1.65 >= canopy.min.y && s.pos.y <= canopy.max.y;
      if (s.debug().act === 'charge' && inBox) chargedInCanopy++;
      if (s.debug().act === 'charge' && !inBox) castOut = true;
      return castOut;
    });
    console.log(`[canopy] 1. canopy: chargedInCanopy=${chargedInCanopy}, castOut=${castOut}, stallWarps=${(s.stats as unknown as { stallWarps: number }).stallWarps}`);
    expect(chargedInCanopy, 'never charges with head inside a canopy').toBe(0);
    expect(castOut, 'warps/moves clear of canopy and casts').toBe(true);
  });

});
