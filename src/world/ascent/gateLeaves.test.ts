// THE GATE LEAVES (the lead, 19:41 / 19:50; the captain's #219 swings them): every arena gate carries two leaves hinged on
// the opening's arena-side face; shut they are exactly `Fort.gate`; their quarter-turn sweep stays on the arena's side and
// clear of every solid; the closing time is 0.9 s. On the always-on seeds, with mutations.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { GATE_CLOSE_TIME, type FortWithLeaves } from './arenas';
import { buildAscent } from './build';
import { gateLeafProblems } from './validate';

const check = (l: Level) => gateLeafProblems(l, new PhysicsWorld(l)).join(' || ');

describe("the arena gates' leaves", () => {
  for (const seed of [1, 2, 3, 7, 42])
    it(`seed ${seed}: two leaves per gate, shut = Fort.gate, the sweep on the arena side and clear`, { timeout: 120_000 }, () => {
      const l = buildAscent(seed);
      const forts = l.forts as FortWithLeaves[];
      expect(forts.filter((f) => f.gate).map((f) => f.id)).toEqual([2, 3, 4]); // (fort 1, the King's ruined fort, is open: no gate)
      for (const f of forts.filter((q) => q.gate)) {
        expect(f.gateLeaves).toHaveLength(2);
        expect(f.gateCloseTime).toBe(GATE_CLOSE_TIME);
      }
      expect(check(l)).toBe('');
    });

  it('the rule bites: a leaf swinging out of the arena, a crate in a sweep, a gate box wider than its leaves, no closing time', { timeout: 120_000 }, () => {
    const l = buildAscent(1);
    const out = structuredClone(l);
    const f4 = (out.forts as FortWithLeaves[]).find((f) => f.id === 4)!;
    f4.gateLeaves![0].openYaw = Math.PI; // swung toward −z: out of the temple hall
    expect(check(out)).toMatch(/fort 4's gate, leaf 0: its sweep leaves the arena's side/);
    const crate = structuredClone(l);
    const l3 = (crate.forts as FortWithLeaves[]).find((f) => f.id === 3)!.gateLeaves![0];
    crate.solids.push({ id: 99701, box: box3(l3.hinge.x + 0.4, l3.hinge.y, l3.hinge.z + 0.6, l3.hinge.x + 1.2, l3.hinge.y + 1.2, l3.hinge.z + 1.4), material: 'wood', tag: 'crate' });
    expect(check(crate)).toMatch(/fort 3's gate, leaf 0: its sweep strikes .*solid 99701 \(crate\)/);
    const wide = structuredClone(l);
    const f2 = wide.forts.find((f) => f.id === 2)!;
    f2.gate = box3(f2.gate!.min.x - 1, f2.gate!.min.y, f2.gate!.min.z, f2.gate!.max.x, f2.gate!.max.y, f2.gate!.max.z);
    expect(check(wide)).toMatch(/fort 2's gate: the shut leaves span/);
    const nt = structuredClone(l);
    delete (nt.forts as FortWithLeaves[])[1].gateCloseTime;
    expect(check(nt)).toMatch(/fort 2's gate: no closing time/);
  });
});
