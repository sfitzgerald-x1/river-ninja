// VILLAGE & CAMP FIRES STAND IN THE OPEN (the user's review of the Waystation fire, 2026-12-23):
// every non-brazier campfire outside the Bandit King's stone-ruin courtyard stands:
//   - ≥ 4.0 m from every building wall, roof, house, or tent
//   - ≥ 2.5 m from every other non-seat solid (trunks, stairs, rocks)
//   - ≥ 1.5 m from every plant (nothing burning in the flames; Waystation & Hamlet are cleared to ≥ 4.5 m)
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { buildJourney } from '../ascent/journey';
import { CAMPFIRES_OPEN } from './campfiresOn';
import { WAYSTATION_VILLAGE_ON } from './waystationVillageOn';

const WALL_CLEAR = 4.0;
const SOLID_CLEAR = 2.5;
const PLANT_CLEAR = 1.5;
const BUILDING_TAGS = new Set(['house', 'teahouse', 'storehouse', 'farm-thatch', 'farm-tile', 'lodging', 'bell-tower', 'village-roof', 'porch', 'wall', 'palisade', 'woodshed', 'shed-roof', 'roof', 'bandit-tent']);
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
      const limit = BUILDING_TAGS.has(s.tag ?? '') ? WALL_CLEAR : SOLID_CLEAR;
      const d = distBox(s.box, x, z);
      if (d < limit) out.push(`campfire #${f.id} (${x.toFixed(1)}, ${z.toFixed(1)}): ${s.tag ?? s.material} #${s.id} is ${d.toFixed(2)} m away (< ${limit} m)`);
    }
    for (const p of l.decor) {
      if (p.id === f.id) continue;
      if (p.kind === 'house' && Math.hypot(p.pos.x - x, p.pos.z - z) < WALL_CLEAR)
        out.push(`campfire #${f.id} (${x.toFixed(1)}, ${z.toFixed(1)}): house(${p.tag ?? '-'}) is ${Math.hypot(p.pos.x - x, p.pos.z - z).toFixed(2)} m away (< ${WALL_CLEAR} m)`);
      if (['grass', 'shrub', 'bush', 'maple', 'pine', 'bamboo', 'cherry', 'reeds'].some((k) => p.kind.toLowerCase().includes(k))) {
        const d = Math.hypot(p.pos.x - x, p.pos.z - z);
        if (d < PLANT_CLEAR) out.push(`campfire #${f.id} (${x.toFixed(1)}, ${z.toFixed(1)}): ${p.kind}(${p.tag ?? '-'}) is ${d.toFixed(2)} m away (< ${PLANT_CLEAR} m)`);
      }
    }
  }
  return out;
}

describe('village campfires stand in the open', () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: every campfire outside the King's stone ruin is ≥ ${WALL_CLEAR} m from buildings, ≥ ${SOLID_CLEAR} m from solids, ≥ ${PLANT_CLEAR} m from plants`, { timeout: 300_000 }, () => {
      expect(faults(buildJourney(seed))).toEqual([]);
    });
  it('the control: with CAMPFIRES_OPEN and WAYSTATION_VILLAGE_ON off, the old Waystation and Hamlet fires fail', { timeout: 300_000 }, () => {
    const was = [CAMPFIRES_OPEN.on, WAYSTATION_VILLAGE_ON.on];
    CAMPFIRES_OPEN.on = WAYSTATION_VILLAGE_ON.on = false;
    try { expect(faults(buildJourney(1)).length).toBeGreaterThanOrEqual(2); } finally { [CAMPFIRES_OPEN.on, WAYSTATION_VILLAGE_ON.on] = was; }
  });
});
