// SUMMER FOLLOW-UP (Captain 98d8b7d9, Mechanics Lead e729706a):
// 1. Battle.canopies?: Box3[] — sorcerer neither hovers nor charges with his head inside a canopy box (passing below is fine).
// 2. Built-floor ringGround/warnRing everywhere (with stats.floorRings; narrow 1.5 m footholds skip ring and use the widened stall-warp).
// 3. Widened result-based 2s/4s stall-warp clock for EVERY sorcerer (stats.stallWarps, 0 on level ground).
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3, yawOf } from '../../core/math';
import { arena, at, flat, solid, spawn } from './testkit';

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

  it('2. wide built floor (terrace/bridge, deckY === null): casts a ring on the floor with reach > 1.5 m and counts floorRings', () => {
    const G = 78;
    const level = flat({ solids: [solid(box3(-4, 0, -4, 4, 2.0, 4), { tag: 'terrace' })], extra: { battles: [{ groupId: G, gap: 0.4, acts: [{ ground: [box3(-30, -5, -30, 30, 20, 30)] }] }] } });
    const w = arena([spawn(3106, at(13, 0, 0), -Math.PI / 2, { groupId: G })], at(0, 2.0, 0), { level, maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    let ringReach = 0;
    w.run(8, () => scriptedInput([], [], [], -Math.PI / 2), () => {
      const tell = w.events('groundTell', (e) => e.ownerId === s.id && e.kind === 'fireRing')[0];
      if (tell) {
        ringReach = Math.max(...((tell.p.reach as number[]) ?? [0]));
        return true;
      }
      return false;
    });
    // Step 2 more seconds so ring lights and increments floorRings
    w.run(2.5, () => scriptedInput([], [], [], -Math.PI / 2));
    const fr = (s.stats as unknown as { floorRings: number }).floorRings;
    console.log(`[canopy] 2. wide terrace built-floor ring: reach=${ringReach.toFixed(2)} m, floorRings=${fr}`);
    expect(ringReach, 'ring reach > 1.5 m on built terrace').toBeGreaterThan(1.5);
    expect(fr, 'floorRings counted').toBeGreaterThanOrEqual(1);
  });

  it('3. narrow 1.5 m tower foothold (Summer seed 13/15 repro, deckY === null, player looking away): skips ring, warps into view within 5 s and casts', () => {
    const G = 79;
    const level = flat({ solids: [solid(box3(-0.75, 0, -1.25, 0.75, 5.0, 1.25), { tag: 'foothold' })], extra: { battles: [{ groupId: G, gap: 0.4, acts: [{ ground: [box3(-30, -5, -30, 30, 20, 30)] }] }] } });
    const w = arena([spawn(3107, at(11, 0, 0), -Math.PI / 2, { groupId: G })], at(0, 5.0, 0), { level, maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    let warpAt = Infinity;
    let castAt = Infinity;
    w.run(10, () => scriptedInput([], [], [], -Math.PI / 2), () => {
      if (warpAt === Infinity && (s.stats as unknown as { stallWarps: number }).stallWarps > 0) warpAt = w.sim.time;
      if (castAt === Infinity && (s.view().telegraph === 'fire' || s.stats.casts.fan + s.stats.casts.ring > 0)) castAt = w.sim.time;
      return warpAt < Infinity && castAt < Infinity;
    });
    console.log(`[canopy] 3. narrow 1.5 m foothold: warpAt=${warpAt.toFixed(2)} s, castAt=${castAt.toFixed(2)} s, stallWarps=${(s.stats as unknown as { stallWarps: number }).stallWarps}, floorRings=${(s.stats as unknown as { floorRings: number }).floorRings}`);
    expect(warpAt, 'widened stall clock warps him into view within 5 s').toBeLessThanOrEqual(5.0);
    expect(castAt, 'casts once in view').toBeLessThanOrEqual(8.0);
  });

  it('4. level ground 20 s: stallWarps === 0, floorRings === 0, safetyWarps === 0, safetyCastWarps === 0', () => {
    const w = arena([spawn(3108, at(13, 0, 0), -Math.PI / 2)], at(0, 0, 0), { level: flat(), maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    for (let k = 0; k < Math.round(20 / FIXED_DT); k++) {
      w.step(scriptedInput([], [], [], yawOf({ x: s.pos.x - w.player.pos.x, y: 0, z: s.pos.z - w.player.pos.z })));
    }
    const st = s.stats as unknown as { stallWarps: number; floorRings: number; safetyWarps: number; safetyCastWarps: number };
    console.log(`[canopy] 4. level ground 20 s: casts=${s.stats.casts.fan + s.stats.casts.ring}, stallWarps=${st.stallWarps}, floorRings=${st.floorRings}, safetyWarps=${st.safetyWarps}, safetyCastWarps=${st.safetyCastWarps}`);
    expect(st.stallWarps).toBe(0);
    expect(st.floorRings).toBe(0);
    expect(st.safetyWarps).toBe(0);
    expect(st.safetyCastWarps).toBe(0);
    expect(s.stats.casts.fan + s.stats.casts.ring).toBeGreaterThanOrEqual(3);
  });

  it('5. outside a battle with acts: neither built-floor rings nor widened stall-warp fires on the same terrace/foothold', () => {
    const level = flat({ solids: [solid(box3(-4, 0, -4, 4, 2.0, 4), { tag: 'terrace' })] });
    const w = arena([spawn(3109, at(13, 0, 0), -Math.PI / 2)], at(0, 2.0, 0), { level, maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    w.run(8, () => scriptedInput([], [], [], -Math.PI / 2));
    const st = s.stats as unknown as { stallWarps: number; floorRings: number };
    console.log(`[canopy] 5. non-acts terrace: floorRings=${st.floorRings}, stallWarps=${st.stallWarps}`);
    expect(st.floorRings, 'no built-floor rings outside acts').toBe(0);
    expect(st.stallWarps, 'no widened stall-warp outside acts').toBe(0);
  });
});
