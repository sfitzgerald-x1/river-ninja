// THE HOLLOW RONIN's GATEHOUSE ROOF: nobody rests on it, and he comes down OUTSIDE (the real player, the built journey), with
// nothing else about the level changed. Seeds 1 and 100; JOURNEY_LONG=1: seeds 1, 2, 3 and 100.
import { describe, expect, it } from 'vitest';
import type { Action, Level } from '../../core/contract';
import { phaseKit } from '../../mechanics/player/jumpkit';
import { rig } from '../../mechanics/player/testkit';
import { longForm } from '../journey/mode';
import { slideTopProblems } from '../slideTop';
import { buildJourney } from './journey';
import { RONIN_ROOF, roninGatehouse } from './roninRoof';

const SEEDS = longForm() ? [1, 2, 3, 100] : [1, 100];
function built(seed: number, on: boolean): Level {
  RONIN_ROOF.on = on;
  try {
    return buildJourney(seed);
  } finally {
    RONIN_ROOF.on = true;
  }
}
const alone = (L: Level) => (l: Level) => Object.assign(l, { ...L, spawns: { ...L.spawns, enemies: [] }, checkpoints: [] });

/** dropped along the roof: standing still, and moving each way at a sprint; 4 s, then where he is */
function drops(L: Level) {
  const house = roninGatehouse(L);
  const top = Math.max(...house.map((s) => s.box.max.y));
  const [x0, x1] = [Math.min(...house.map((s) => s.box.min.x)), Math.max(...house.map((s) => s.box.max.x))];
  const [z0, z1] = [Math.min(...house.map((s) => s.box.min.z)), Math.max(...house.map((s) => s.box.max.z))];
  const rest: string[] = [];
  const inside: string[] = [];
  let n = 0;
  for (const phase of [false, true]) for (let x = x0 + 0.1; x <= x1 - 0.1 + 1e-9; x += 0.65) for (const z of [z0 + 0.1, (z0 + z1) / 2 - 0.15]) for (const [name, yaw, down] of [['still', 0, []], ['toward the court', 0, ['forward']], ['away', Math.PI, ['forward']], ['along', Math.PI / 2, ['forward']]] as [string, number, Action[]][]) {
    n++;
    const r = rig({ x, y: top + 1.4, z }, { yaw, level: alone(L), ...(phase ? { combat: phaseKit() } : {}) });
    let stood = 0;
    // (the stick is let go once he has touched the roof: what the roof does with him, not where he steers after)
    let touched = false;
    for (let i = 0; i < 240; i++) {
      if (r.p.pos.y < top + 0.75) touched = true;
      r.step({ yaw, down: touched ? [] : down });
      if (r.p.motor.grounded && r.p.pos.y > top - 0.2) stood++;
    }
    const at = `x ${x.toFixed(2)} z ${z.toFixed(2)} ${name}${phase ? ' (Phase)' : ''}: (${r.p.pos.x.toFixed(1)}, ${r.p.pos.y.toFixed(1)}, ${r.p.pos.z.toFixed(1)})`;
    if (r.p.pos.y > top - 0.5 || stood > 0) rest.push(at);
    else if (r.p.pos.z > (z0 + z1) / 2) inside.push(at);
  }
  return { n, rest, inside };
}

describe('the Hollow Ronin’s gatehouse roof is no place to stand', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}: dropped anywhere along it he does not rest there and comes down outside the fort; without the coping he stays`, () => {
      const L = built(seed, true);
      const d = drops(L);
      const was = drops(built(seed, false));
      console.log(`RONIN ROOF seed ${seed}: gatehouse ${roninGatehouse(L).map((s) => `#${s.id} ${s.tag}`).join(', ')}; ${d.n} drops: ${d.rest.length} rest, ${d.inside.length} inside; without the coping ${was.rest.length} rest`);
      expect(d.rest).toEqual([]);
      expect(d.inside).toEqual([]);
      expect(was.rest.length).toBeGreaterThan(was.n / 2);
    }, 900_000);

  it('two new stones and nothing else: every other record is the same, and the level’s rule for slide-off tops holds', () => {
    for (const seed of SEEDS) {
      const [a, b] = [built(seed, false), built(seed, true)];
      const added = b.solids.filter((s) => s.tag === RONIN_ROOF.tag);
      expect(added.length).toBe(2);
      expect(b.solids.slice(0, a.solids.length)).toEqual(a.solids);
      expect(b.solids.length).toBe(a.solids.length + 2);
      for (const k of Object.keys(a) as (keyof Level)[]) if (k !== 'solids') expect(b[k], `seed ${seed}: ${String(k)}`).toEqual(a[k]);
      // (the roof is wholly covered: no strip of it is left to stand on or take hold of)
      const house = roninGatehouse(b);
      const area = (s: { box: { min: { x: number; z: number }; max: { x: number; z: number } } }) => (s.box.max.x - s.box.min.x) * (s.box.max.z - s.box.min.z);
      expect(added.reduce((q, s) => q + area(s), 0)).toBeCloseTo(house.reduce((q, s) => q + area(s), 0), 6);
      const ids = added.map((s) => s.id);
      expect(slideTopProblems(b).filter((p) => ids.some((id) => p.includes(`solid ${id} `)))).toEqual([]);
    }
  }, 900_000);
});
