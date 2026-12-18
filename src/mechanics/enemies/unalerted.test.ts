// UNALERTED behaviour is bit-for-bit what it was before pursuit: the river valley's ninjas, nobody to perceive, 60 s.
import { expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { buildRiverValley } from '../../world';
import { spawnEnemies } from '../shared/enemy';
import { stubShuriken } from '../shared/testing/stubs';
import { createNinja } from './index';
import { PURSUIT } from './nav';

/** FNV-1a over every ninja's position and yaw (rounded to 1e-6) on every tick. */
export function unalertedHash(seconds = 60): { hash: string; ninjas: number; ticks: number } {
  const level = buildRiverValley(1);
  const sim = new Sim(level);
  const ninjas = spawnEnemies(level, { ninja: createNinja }, { shuriken: stubShuriken }, (a) => sim.add(a));
  let h = 0x811c9dc5;
  const mix = (v: number) => {
    const s = Math.round(v * 1e6).toString();
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  };
  const ticks = Math.round(seconds / FIXED_DT);
  for (let t = 0; t < ticks; t++) {
    sim.step(emptyInput(), FIXED_DT);
    for (const n of ninjas) {
      mix(n.pos.x);
      mix(n.pos.y);
      mix(n.pos.z);
      mix(n.yaw);
    }
  }
  return { hash: h.toString(16), ninjas: ninjas.length, ticks };
}

it('unalerted: the river valley\'s 27 ninjas over 60 s move exactly the same with pursuit on and off (per-tick hash)', () => {
  // (verified against origin/main itself as well: 80ffa01f on main @ 7f67e97 and on this branch — see the report)
  PURSUIT.enabled = false;
  const off = unalertedHash();
  PURSUIT.enabled = true;
  const on = unalertedHash();
  expect(on.ninjas).toBe(27);
  expect(on.hash).toBe(off.hash);
}, 120_000);
