// VILLAGE CAMPFIRES STAND IN THE OPEN (the user's review of the Waystation fire, 2026-12-23):
// every non-brazier campfire outside the Bandit King's stone-ruin courtyard stands ≥ 4.0 m from every wall/eave
// (excluding seat logs around the fire itself) and ≥ 4.0 m from every plant (grass, shrub, tree, bamboo).
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { buildJourney } from '../ascent/journey';
import { CAMPFIRES_OPEN } from './campfiresOn';

const CLEAR = 4.0;
const distBox = (b: { min: { x: number; z: number }; max: { x: number; z: number } }, x: number, z: number) =>
  Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z));

function faults(l: Level): string[] {
  const king = l.forts.find((f) => f.id === 1)!.courtyard;
  const inKing = (x: number, z: number) => x >= king.min.x && x <= king.max.x && z >= king.min.z && z <= king.max.z;
  const out: string[] = [];
  for (const f of l.decor) {
    if (f.kind !== 'campfire' || f.tag === 'brazier' || inKing(f.pos.x, f.pos.z)) continue;
    const { x, z } = f.pos;
    for (const s of l.solids) {
      if (s.tag === 'seat') continue;
      const d = distBox(s.box, x, z);
      if (d < CLEAR) out.push(`campfire #${f.id} (${x.toFixed(1)}, ${z.toFixed(1)}): ${s.tag ?? s.material} #${s.id} is ${d.toFixed(2)} m away (< ${CLEAR} m)`);
    }
    for (const p of l.decor) {
      if (p.id === f.id || !['grass', 'shrub', 'bush', 'maple', 'pine', 'bamboo', 'cherry', 'reeds'].some((k) => p.kind.toLowerCase().includes(k))) continue;
      const d = Math.hypot(p.pos.x - x, p.pos.z - z);
      if (d < CLEAR) out.push(`campfire #${f.id} (${x.toFixed(1)}, ${z.toFixed(1)}): ${p.kind}(${p.tag ?? '-'}) is ${d.toFixed(2)} m away (< ${CLEAR} m)`);
    }
  }
  return out;
}

describe('village campfires stand in the open', () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: every campfire outside the King's stone ruin is ≥ ${CLEAR} m from walls and plants`, { timeout: 300_000 }, () => {
      expect(faults(buildJourney(seed))).toEqual([]);
    });
  it('the control: with CAMPFIRES_OPEN off, the old Waystation and Hamlet fires fail', { timeout: 300_000 }, () => {
    const was = CAMPFIRES_OPEN.on;
    CAMPFIRES_OPEN.on = false;
    try { expect(faults(buildJourney(1)).length).toBeGreaterThanOrEqual(2); } finally { CAMPFIRES_OPEN.on = was; }
  });
});
