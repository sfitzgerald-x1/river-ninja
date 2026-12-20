// THE DOOR LINE FOR HIS ECHOES (the Lead's escort rule): while his own fort's close is pending (he engaged, the gate not
// yet solid) no echo of his rises in his gate box (grown by its radius + 0.1 m) — an echo is a body, and a body in the
// doorway holds the gate open. (His ward strips already keep a metre: wardClearOf.) A sweep: the player just inside the
// test hall's door (south wall, z −12), his portal in eight directions round the player, every echo spot he picks.
import { describe, expect, it } from 'vitest';
import type { Fort } from '../../../core/contract';
import { makeHit } from '../../shared/damage';
import { inDoorway } from '../shared/doorline';
import { ECHO } from './echo';
import { MASTER_AI } from './master';
import { at, engage, masterSpawn, pastEngageBeat, pastPostRoar, setupReal, templeHall } from './testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;

describe('the door line: his echoes', () => {
  it('while his close is pending, no echo rises in his gate box (a sweep of player spots inside the door × portal directions)', () => {
    const w = setupReal(at(0, 0, -10.5), masterSpawn(), templeHall());
    const b = w.master as B;
    const p = w.player as B;
    w.run(0.05);
    engage(w);
    pastEngageBeat(w);
    // into stage 2 (his strings), at a low pool (the largest sets)
    b.health.hp = 1;
    b.receiveHit(makeHit(p, b, { kind: 'swipe', heavy: false, damage: 200, knockback: 0 }), w.ctx());
    for (let i = 0; i < 300 && b.breaking; i++) w.step();
    pastPostRoar(w);
    b.health.hp = b.health.max * MASTER_AI.stage2.lowBelow;
    const fort = w.sim.level.forts[0] as Fort;
    expect(b.bossInfo().engaged).toBe(true);
    let rose = 0;
    let inDoor = 0;
    for (const x of [-3, -1.5, 0, 1.5, 3])
      for (const z of [-11.4, -11.0, -10.6])
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4;
          Object.assign(p.pos, { x, z });
          const portal = at(x + Math.sin(a) * 2.6, 0, z + Math.cos(a) * 2.6);
          b.echoes.length = 0;
          b.spawnEchoes(w.ctx(), { ...p.pos }, portal, p);
          for (const e of b.echoes) {
            rose++;
            if (inDoorway({ ...fort, wards: [] }, e.pos, ECHO.radius - 0.1)) inDoor++;
          }
          b.echoes.length = 0;
        }
    console.log(`[echodoor] echoes risen ${rose}; in his gate box ${inDoor}`);
    expect(rose).toBeGreaterThan(20);
    expect(inDoor).toBe(0);
  });
});
