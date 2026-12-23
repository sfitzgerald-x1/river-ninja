// PROBE, not for merging: every piece of the three bosses' gates on the join of the valley and the King's gate, field by field, the leaves from the game's own controller.
import { expect, it } from 'vitest';
import { GateController } from '../../core/gates';
import { Sim } from '../../core/sim';
import { buildAscent } from './build';
import { buildJourney } from './journey';

for (const [name, build] of [['ascent', buildAscent], ['journey', buildJourney]] as const)
  for (const seed of [1, 2, 3])
    it(`${name}, seed ${seed}`, () => {
      const sim = new Sim(build(seed));
      new GateController(sim);
      const own = [...sim.level.solids.filter((s) => s.tag === 'seal-post' || s.tag === 'seal-lintel'), ...sim.physics.dynamicSolids().filter((s) => s.tag === 'seal')];
      for (const s of own) console.log(`GATE FIELDS ${name} seed ${seed}: ${JSON.stringify(s)}`);
      const sheds = own.filter((s) => s.slideTop), king = own.filter((s) => s.box.max.x > -43 && s.box.max.x < -33 && s.box.max.z < 60);
      expect(sheds.map((s) => s.tag).sort()).toEqual(['seal', 'seal-lintel', 'seal-post', 'seal-post']);
      expect(new Set(sheds)).toEqual(new Set(king));
    }, 300_000);
