import { describe, expect, it, vi } from 'vitest';
import { buildAscentPreview, escarpmentFaces } from './relief';
import { ascent1ADraft } from './relief.draft';

vi.setConfig({ testTimeout: 120_000 });

describe('the escarpments as data (World Art anchors)', () => {
  it('seed 1: every arena with a hard line has face runs; points ≤ 4 m apart; lip over foot by the stated height', () => {
    const L = ascent1ADraft();
    const p = buildAscentPreview(L, 1);
    const faces = escarpmentFaces(p.level.terrain, L, p.info);
    const arenas = L.stops.filter((s) => s.boss && s.pad).slice(0, -1).map((s) => s.id);
    for (const a of arenas) {
      const runs = faces.filter((f) => f.arena === a);
      const len = runs.reduce((t, r) => t + r.lip.slice(1).reduce((u, q, k) => u + Math.hypot(q[0] - r.lip[k][0], q[2] - r.lip[k][2]), 0), 0);
      console.log(`  ${a}: ${runs.length} runs, ${len.toFixed(0)} m of lip, heights ${Math.min(...runs.flatMap((r) => r.height)).toFixed(1)}–${Math.max(...runs.flatMap((r) => r.height)).toFixed(1)} m`);
      expect(len).toBeGreaterThan(60);
    }
    for (const r of faces) {
      expect(r.lip.length).toBe(r.foot.length);
      expect(r.lip.length).toBe(r.height.length);
      for (let k = 0; k < r.lip.length; k++) {
        if (k) expect(Math.hypot(r.lip[k][0] - r.lip[k - 1][0], r.lip[k][2] - r.lip[k - 1][2])).toBeLessThanOrEqual(4.01);
        expect(Math.abs(r.lip[k][1] - r.foot[k][1] - r.height[k])).toBeLessThan(0.02);
        expect(r.height[k]).toBeGreaterThanOrEqual(3);
      }
    }
  });
});
