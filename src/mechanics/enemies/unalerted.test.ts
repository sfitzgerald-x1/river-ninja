// UNALERTED behaviour is bit-for-bit what it was before pursuit: two FROZEN pieces of the former river valley (seed 1) —
// the Heron Gate fort (squad G4: two blades patrolling the fort's wall-walks, a blade and an archer posted) and the
// terraces (squad G2: a blade on a 4-point patrol square, one on a long out-and-back, an archer posted) — nobody to
// perceive, 60 s each. (Re-scoped from the whole valley's 27 ninjas, hash 80ffa01f, when the valley was removed: the
// pieces keep the valley's terrain grid, so physics inside them is bit-identical; the blade set is smaller.)
import { expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { spawnEnemies } from '../shared/enemy';
import { thawLevel } from '../shared/testing/frozenLevel';
import { stubShuriken } from '../shared/testing/stubs';
import { HERON_GATE } from './fixtures/heronGate';
import { TERRACES } from './fixtures/terraces';
import { createNinja } from './index';
import { PURSUIT } from './nav';

/** FNV-1a over every ninja's position and yaw (rounded to 1e-6) on every tick, over each frozen piece in turn. */
export function unalertedHash(seconds = 60, levels: (() => Level)[] = [() => thawLevel(HERON_GATE), () => thawLevel(TERRACES)]): { hash: string; ninjas: number; ticks: number } {
  let h = 0x811c9dc5;
  const mix = (v: number) => {
    const s = Math.round(v * 1e6).toString();
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  };
  const ticks = Math.round(seconds / FIXED_DT);
  let count = 0;
  for (const make of levels) {
    const level = make();
    const sim = new Sim(level);
    const ninjas = spawnEnemies(level, { ninja: createNinja }, { shuriken: stubShuriken }, (a) => sim.add(a));
    count += ninjas.length;
    for (let t = 0; t < ticks; t++) {
      sim.step(emptyInput(), FIXED_DT);
      for (const n of ninjas) {
        mix(n.pos.x);
        mix(n.pos.y);
        mix(n.pos.z);
        mix(n.yaw);
      }
    }
  }
  return { hash: h.toString(16), ninjas: count, ticks };
}

it('unalerted: the Heron Gate and terrace squads (7 ninjas) over 60 s move exactly the same with pursuit on and off (per-tick hash, pinned)', () => {
  PURSUIT.enabled = false;
  const off = unalertedHash();
  PURSUIT.enabled = true;
  const on = unalertedHash();
  expect(on.ninjas).toBe(7);
  expect(on.hash).toBe(off.hash);
  expect(on.hash).toBe('d3db8c63');
}, 120_000);
