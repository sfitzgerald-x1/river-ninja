// THE BOSS WARD (the Ronin's arena; Fort.wards): a phantom never chooses an appear spot inside — or within
// PHANTOM_AI.wardClear m of — one of its fort's ward boxes. (The enemies coder's ward check found an appear spot 0.93 m
// from the east ward at (15.47, 0, −1.89): `rn/enemies-ronin-ward` de12dd4, seed 2.)
import { describe, expect, it } from 'vitest';
import type { Fort } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { PHANTOM_AI } from './phantom';
import { at, flatLevel, setup, spawn } from './testkit';

const FORT_ID = 31;
const WARD = box3(16, 0, -10, 16.4, 14, 10); // an east ward wall, x 16 … 16.4
function rig(wards: boolean) {
  const l = flatLevel();
  const fort: Fort = { id: FORT_ID, name: 'Ward Keep', bounds: box3(-20, 0, -12, 20, 8, 12), courtyard: box3(-16, 0, -10, 16, 8, 10), entrances: [], bossSpawnId: -1, ...(wards ? { wards: [WARD] } : {}) };
  const w = setup([spawn(101, at(10, 0, 0), 0, 'phantom', { fortId: FORT_ID })], at(0, 0, -4), { ...l, forts: [fort] }, 0);
  w.run(0.05);
  const ph = w.phantoms[0] as unknown as { appearFilter(from?: Vec3): (q: Vec3) => boolean };
  return ph.appearFilter();
}

describe('a phantom keeps its appear spots clear of its fort\'s boss ward', () => {
  it(`refuses a spot within ${PHANTOM_AI.wardClear} m of a ward box (or inside it); accepts one beyond that; no wards → no change`, () => {
    const f = rig(true);
    expect(f(at(16 - 0.9, 0, 0))).toBe(false); // 0.9 m from the ward's west face
    expect(f(at(16 - 0.5, 0, -1.89))).toBe(false); // the reported case: ≈ 0.5 m inside the clearance
    expect(f(at(16.2, 0, 0))).toBe(false); // inside the ward box
    expect(f(at(16 - 1.1, 0, 0))).toBe(true); // 1.1 m clear
    const g = rig(false);
    expect(g(at(16 - 0.9, 0, 0))).toBe(true); // a fort without wards: unchanged
  });
});
