// Captain 25ac98fc: per-spot deckY on rain marks, fireRing groundTell, and fireZone patches.
// Pools in the lookout bay (77.0), on the stair head, and on the gallery (77.6) each name their OWN floor's height,
// and beyond the edge there is no mark and no fire.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { arena, at, flat, solid, spawn } from './testkit';
import { SORCERER } from './spells';

describe('per-spot deckY on stepped built floors (Captain 25ac98fc)', { timeout: 60_000 }, () => {
  it('rain marks, fireRing, and fireZone each name their OWN floor height (gallery 77.6, lookout bay 77.0, stair head 77.3) and omit beyond edge', () => {
    const GALLERY_Y = 77.6;
    const BAY_Y = 77.0;
    const STAIR_Y = 77.3;
    const level = flat({
      solids: [
        solid(box3(-8, GALLERY_Y - 1, -8, 8, GALLERY_Y, 8), { tag: 'watch-gallery' }),
        solid(box3(8, BAY_Y - 1, -4, 14, BAY_Y, 4), { tag: 'watch-bay' }),
        solid(box3(-12, STAIR_Y - 1, -3, -8, STAIR_Y, 3), { tag: 'watch-stair-head' }),
      ],
    });
    const w = arena([spawn(2199, at(0, GALLERY_Y, -6), 0)], at(11, BAY_Y, 0), { level, maxHp: 5000 });
    const s = w.sorcerers[0];
    w.step();
    w.alertAll();
    // 1. Force a ring on the lookout bay (77.0) -> groundTell.deckY must be 77.0, NOT 77.6!
    (s as unknown as { restLeft: number }).restLeft = 1.2;
    let bayRingDeckY: number | undefined;
    const zoneDecks: { x: number; y: number; deckY?: number }[] = [];
    w.sim.events.on('groundTell', (e) => {
      if (e.ownerId === s.id && e.kind === 'fireRing' && bayRingDeckY === undefined) bayRingDeckY = e.deckY;
    });
    w.sim.events.on('fireZone', (e) => {
      if (e.ownerId === s.id) zoneDecks.push({ x: e.pos.x, y: e.pos.y, deckY: e.deckY });
    });
    w.run(6, () => scriptedInput([], [], [], Math.atan2(s.pos.x - w.player.pos.x, s.pos.z - w.player.pos.z)), () => bayRingDeckY !== undefined);
    expect(bayRingDeckY, 'ring on lookout bay names BAY_Y (77.0), not GALLERY_Y (77.6)').toBeCloseTo(BAY_Y, 1);

    // 2. Drop hp <= 50% and trigger sky-rain across gallery (77.6), bay (77.0), stair head (77.3), and open drop beyond edge ->
    //    every RainMarkView.deckY must match its own mark.y, and zero marks appear below GALLERY_Y - 3!
    (s as unknown as { health: { hp: number } }).health.hp = Math.floor(SORCERER.hp * 0.4);
    (s as unknown as { sinceStorm: number }).sinceStorm = 99;
    const seenMarks: { x: number; y: number; deckY?: number }[] = [];
    for (let k = 0; k < Math.round(14 / FIXED_DT); k++) {
      Object.assign(w.player.pos, { x: 6, y: GALLERY_Y, z: 0 });
      w.step(scriptedInput([], [], [], Math.atan2(s.pos.x - w.player.pos.x, s.pos.z - w.player.pos.z)));
      const rm = s.view().rainMarks;
      if (rm && rm.length > 0 && seenMarks.length < 48) {
        for (const m of rm) seenMarks.push({ x: m.x, y: m.y, deckY: m.deckY });
      }
    }
    const offEdgeMarks = seenMarks.filter((m) => m.y < GALLERY_Y - 3.0);
    const mismatched = seenMarks.filter((m) => m.deckY === undefined || Math.abs(m.deckY - m.y) > 0.05);
    const mismatchedZones = zoneDecks.filter((z) => z.deckY === undefined || Math.abs(z.deckY - z.y) > 0.05);
    console.log(`[perSpotDeckY] bayRingDeckY=${bayRingDeckY?.toFixed(2)}, rainMarks=${seenMarks.length}, offEdge=${offEdgeMarks.length}, mismatchedMarks=${mismatched.length}, zones=${zoneDecks.length}, mismatchedZones=${mismatchedZones.length}`);
    expect(seenMarks.length, 'rain marks collected').toBeGreaterThan(0);
    expect(offEdgeMarks.length, 'no rain mark beyond the edge').toBe(0);
    expect(mismatched.length, 'every rain mark names its own floor height').toBe(0);
    expect(mismatchedZones.length, 'every fireZone names its own floor height').toBe(0);
  });
});
